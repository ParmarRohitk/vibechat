import { HeadObjectCommand } from "@aws-sdk/client-s3";
import { after } from "next/server";
import { auth } from "@/lib/auth";
import { hasPendingDeletionRequest } from "@/lib/account-status";
import { getConversationMembership } from "@/lib/conversations";
import { errorResponse } from "@/lib/http";
import { prisma } from "@/lib/prisma";
import { conversationChannel, getPusher } from "@/lib/realtime";
import { getStorage } from "@/lib/storage";
import { inferMediaKind } from "@/lib/media/constants";
import { countWords } from "@/lib/word-count";
import { z } from "zod";
import { checkRateLimit } from "@/lib/rate-limit";

const normalizeContentType = (value: string) => value.split(";")[0]?.trim().toLowerCase() ?? "";

const attachmentSchema = z.object({
  key: z.string().min(1).max(500),
  fileName: z.string().min(1).max(180),
  contentType: z.string().min(1).max(120).transform(normalizeContentType),
  size: z.number().int().positive().max(25 * 1024 * 1024),
  viewLimit: z.union([z.literal(1), z.literal(2), z.literal(3), z.null()]).optional(),
});
const sendSchema = z.object({
  body: z.string().trim().max(5000).default(""),
  replyToId: z.string().cuid().optional(),
  attachments: z.array(attachmentSchema).max(5).default([]),
}).refine((value) => value.body.length > 0 || value.attachments.length > 0, {
  message: "Write a message or attach a file.",
});

type RouteContext = { params: Promise<{ conversationId: string }> };

export async function GET(request: Request, { params }: RouteContext) {
  const session = await auth();
  if (!session?.user?.id) return errorResponse("Sign in required.", 401);
  const { conversationId } = await params;
  const membership = await getConversationMembership(conversationId, session.user.id);
  if (!membership) {
    return errorResponse("Conversation not found.", 404);
  }
  if (membership.conversation.status !== "ACCEPTED") {
    return Response.json({ messages: [], hasMore: false, status: membership.conversation.status });
  }

  const url = new URL(request.url);
  const cursor = url.searchParams.get("before");
  const search = url.searchParams.get("search")?.trim().slice(0, 100);
  if (cursor && !Number.isFinite(Date.parse(cursor))) {
    return errorResponse("Invalid message cursor.");
  }

  const now = new Date();
  const expired = await prisma.message.findMany({
    where: {
      conversationId,
      OR: [{ expiresAt: { lte: now } }, { deletedAt: { not: null } }],
    },
    select: { id: true },
    take: 500,
  });
  if (expired.length) {
    const expiredIds = expired.map((m) => m.id);
    // Hard-delete expired/deleted messages so chat stays completely clean.
    await prisma.message.deleteMany({ where: { id: { in: expiredIds } } });
  }

  const messages = await prisma.message.findMany({
    where: {
      conversationId,
      deletedAt: null,
      hiddenFor: { none: { userId: session.user.id } },
      OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
      ...(cursor ? { createdAt: { lt: new Date(cursor) } } : {}),
      ...(search
        ? {
            OR: [
              { body: { contains: search, mode: "insensitive" as const } },
              { attachments: { some: { fileName: { contains: search, mode: "insensitive" as const } } } },
            ],
          }
        : {}),
    },
    orderBy: { createdAt: "desc" },
    take: 51,
    include: {
      sender: { select: { id: true, name: true, username: true, image: true } },
      replyTo: { select: { id: true, body: true, sender: { select: { name: true, username: true } } } },
      attachments: { select: { id: true, fileName: true, contentType: true, size: true } },
      reactions: { select: { id: true, emoji: true, userId: true } },
      receipts: { select: { userId: true, deliveredAt: true, readAt: true } },
    },
  });
  const hasMore = !search && messages.length > 50;
  const page = messages.slice(0, 50);
  const allAttachmentIds = page.flatMap((m) => m.attachments.map((a) => a.id));
  const mediaItems = allAttachmentIds.length
    ? await prisma.mediaItem.findMany({
        where: { ownerId: session.user.id, attachmentId: { in: allAttachmentIds } },
        select: { id: true, attachmentId: true, kind: true, viewLimit: true, viewsUsed: true, status: true },
      })
    : [];
  const mediaMap = new Map(mediaItems.map((item) => [item.attachmentId, item]));
  const enrichedPage = page.map((message) => ({
    ...message,
    attachments: message.attachments.map((attachment) => ({
      ...attachment,
      mediaItem: mediaMap.get(attachment.id) ?? null,
    })),
  }));
  const receivedMessageIds = page
    .filter((message) => message.senderId !== session.user.id)
    .map((message) => message.id);
  if (receivedMessageIds.length) {
    const delivered = await prisma.messageReceipt.updateMany({
      where: { userId: session.user.id, messageId: { in: receivedMessageIds }, deliveredAt: null },
      data: { deliveredAt: new Date() },
    });
    if (delivered.count) {
      try {
        await getPusher().trigger(conversationChannel(conversationId), "receipt:delivered", {
          userId: session.user.id,
          messageIds: receivedMessageIds,
          deliveredAt: new Date(),
        });
      } catch (error) {
        console.error("Messages were delivered but realtime receipt delivery failed", error);
      }
    }
  }
  return Response.json({ messages: enrichedPage.reverse(), hasMore });
}

export async function POST(request: Request, { params }: RouteContext) {
  const [session, { conversationId }, rawBody] = await Promise.all([
    auth(),
    params,
    request.json().catch(() => null),
  ]);
  if (!session?.user?.id) return errorResponse("Sign in required.", 401);

  const parsed = sendSchema.safeParse(rawBody);
  if (!parsed.success) return errorResponse(parsed.error.issues[0]?.message ?? "Invalid message.");

  const attachments: z.infer<typeof attachmentSchema>[] = parsed.data.attachments;
  if (attachments.some((attachment) => !attachment.key.startsWith(`users/${session.user.id}/`))) {
    return errorResponse("Invalid attachment.");
  }

  const verifyAttachments = async () => {
    if (!attachments.length) return;
    const { client, bucket } = getStorage();
    await Promise.all(
      attachments.map(async (attachment) => {
        const head = await client.send(new HeadObjectCommand({ Bucket: bucket, Key: attachment.key }));
        const headType = normalizeContentType(head.ContentType ?? "");
        if (head.ContentLength !== attachment.size || headType !== attachment.contentType) {
          throw new Error("MISMATCH");
        }
      }),
    );
  };

  let allowed = false;
  let locked = false;
  let conversation: {
    status: string;
    disappearMode: "OFF" | "AFTER_SEEN" | "TIMER";
    disappearSeconds: number | null;
    members: {
      userId: string;
      user: {
        id: string;
        name: string | null;
        username: string | null;
        image: string | null;
        blocks: { blockerId: string }[];
        blockedBy: { blockerId: string }[];
      };
    }[];
  } | null = null;
  let replyTarget: { id: string; body: string; sender: { name: string | null; username: string | null } } | null = null;

  try {
    [allowed, locked, conversation, replyTarget] = await Promise.all([
      checkRateLimit(`message:${session.user.id}`, 60, 60 * 1000),
      hasPendingDeletionRequest(session.user.id),
      prisma.conversation.findUnique({
        where: { id: conversationId },
        select: {
          status: true,
          disappearMode: true,
          disappearSeconds: true,
          members: {
            select: {
              userId: true,
              user: {
                select: {
                  id: true,
                  name: true,
                  username: true,
                  image: true,
                  blocks: { where: { blockedId: session.user.id }, select: { blockerId: true }, take: 1 },
                  blockedBy: { where: { blockerId: session.user.id }, select: { blockerId: true }, take: 1 },
                },
              },
            },
          },
        },
      }),
      parsed.data.replyToId
        ? prisma.message.findFirst({
            where: { id: parsed.data.replyToId, conversationId, deletedAt: null },
            select: { id: true, body: true, sender: { select: { name: true, username: true } } },
          })
        : Promise.resolve(null),
      verifyAttachments(),
    ]);
  } catch (error) {
    if (error instanceof Error && error.message === "MISMATCH") {
      return errorResponse("The uploaded file did not match its declared details.");
    }
    console.error("Could not verify uploaded attachment", error);
    return errorResponse("The uploaded file could not be verified.", 400);
  }

  if (locked) {
    return errorResponse("Your account is restricted while your deletion request is under review.", 403);
  }
  if (!allowed) {
    return errorResponse("You're sending messages too quickly. Try again in a minute.", 429);
  }
  const senderMember = conversation?.members.find((member) => member.userId === session.user.id);
  if (!conversation || !senderMember) {
    return errorResponse("Conversation not found.", 404);
  }
  if (conversation.status !== "ACCEPTED") {
    return errorResponse("This chat request must be approved before sending messages.", 403);
  }
  const recipient = conversation.members.find((member) => member.userId !== session.user.id);
  if (!recipient || recipient.user.blocks.length > 0 || recipient.user.blockedBy.length > 0) {
    return errorResponse("You can't send messages in this conversation.", 403);
  }
  if (parsed.data.replyToId && !replyTarget) {
    return errorResponse("The message you're replying to wasn't found.");
  }

  const expiresAt =
    conversation.disappearMode === "TIMER" && conversation.disappearSeconds
      ? new Date(Date.now() + conversation.disappearSeconds * 1000)
      : null;

  const created = await prisma.message.create({
    data: {
      conversationId,
      senderId: session.user.id,
      body: parsed.data.body,
      replyToId: parsed.data.replyToId,
      expiresAt,
    },
    select: {
      id: true,
      conversationId: true,
      body: true,
      senderId: true,
      createdAt: true,
      editedAt: true,
      deletedAt: true,
      expiresAt: true,
    },
  });

  const createdAttachments = attachments.length
    ? await prisma.attachment.createManyAndReturn({
        data: attachments.map((attachment) => ({
          messageId: created.id,
          fileName: attachment.fileName,
          contentType: attachment.contentType,
          size: attachment.size,
          storageKey: attachment.key,
        })),
        select: { id: true, fileName: true, contentType: true, size: true, storageKey: true },
      })
    : [];

  const senderMediaMap = new Map<string, { id: string; kind: "PHOTO" | "VIDEO" | "AUDIO"; viewLimit: number | null; viewsUsed: number; status: "ACTIVE" | "EXPIRED" }>();
  const recipientMediaMap = new Map<string, { id: string; kind: "PHOTO" | "VIDEO" | "AUDIO"; viewLimit: number | null; viewsUsed: number; status: "ACTIVE" | "EXPIRED" }>();
  const mediaRowsToCreate: {
    ownerId: string;
    senderId: string;
    chatName: string;
    conversationId: string;
    messageId: string;
    attachmentId: string;
    s3Key: string;
    fileName: string;
    contentType: string;
    size: number;
    kind: "PHOTO" | "VIDEO" | "AUDIO";
    caption: string;
    viewLimit: number | null;
  }[] = [];

  for (let i = 0; i < createdAttachments.length; i++) {
    const att = createdAttachments[i];
    const kind = inferMediaKind(att.contentType);
    if (!kind) continue;
    const viewLimit = attachments[i]?.viewLimit ?? null;
    const caption = parsed.data.body.slice(0, 500);
    const senderLabel = senderMember.user.username ? `@${senderMember.user.username}` : (senderMember.user.name ?? "Direct chat");
    const recipientLabel = recipient.user.username ? `@${recipient.user.username}` : (recipient.user.name ?? "Direct chat");
    mediaRowsToCreate.push(
      {
        ownerId: session.user.id,
        senderId: session.user.id,
        chatName: recipientLabel,
        conversationId,
        messageId: created.id,
        attachmentId: att.id,
        s3Key: att.storageKey,
        fileName: att.fileName,
        contentType: att.contentType,
        size: att.size,
        kind,
        caption,
        viewLimit,
      },
      {
        ownerId: recipient.userId,
        senderId: session.user.id,
        chatName: senderLabel,
        conversationId,
        messageId: created.id,
        attachmentId: att.id,
        s3Key: att.storageKey,
        fileName: att.fileName,
        contentType: att.contentType,
        size: att.size,
        kind,
        caption,
        viewLimit,
      },
    );
  }

  if (mediaRowsToCreate.length > 0) {
    const insertedMedia = await prisma.mediaItem.createManyAndReturn({
      data: mediaRowsToCreate,
      select: { id: true, ownerId: true, attachmentId: true, kind: true, viewLimit: true, viewsUsed: true, status: true },
    });
    for (const row of insertedMedia) {
      const meta = { id: row.id, kind: row.kind, viewLimit: row.viewLimit, viewsUsed: row.viewsUsed, status: row.status };
      if (row.ownerId === session.user.id) senderMediaMap.set(row.attachmentId, meta);
      else recipientMediaMap.set(row.attachmentId, meta);
    }
  }

  const publicAttachmentsSender = createdAttachments.map(({ id, fileName, contentType, size }) => ({
    id,
    fileName,
    contentType,
    size,
    mediaItem: senderMediaMap.get(id) ?? null,
  }));
  const publicAttachmentsRecipient = createdAttachments.map(({ id, fileName, contentType, size }) => ({
    id,
    fileName,
    contentType,
    size,
    mediaItem: recipientMediaMap.get(id) ?? null,
  }));

  const hasMedia = mediaRowsToCreate.length > 0;
  const baseMessage = {
    ...created,
    sender: {
      id: senderMember.user.id,
      name: senderMember.user.name,
      username: senderMember.user.username,
      image: senderMember.user.image,
    },
    replyTo: replyTarget,
    reactions: [],
    receipts: [{ userId: recipient.userId, deliveredAt: null, readAt: null }],
  };
  const message = { ...baseMessage, attachments: publicAttachmentsSender };
  const realtimeMessage = { ...baseMessage, attachments: publicAttachmentsRecipient };

  let realtimeUnavailable = false;
  try {
    await getPusher().trigger(conversationChannel(conversationId), "message:new", realtimeMessage);
  } catch (error) {
    realtimeUnavailable = true;
    console.error("Message was saved but realtime delivery failed", error);
  }

  const senderId = session.user.id;
  const recipientId = recipient.userId;
  const wordCount = countWords(parsed.data.body);
  const sentAt = created.createdAt;
  after(async () => {
    await Promise.all([
      prisma.messageReceipt
        .create({ data: { messageId: created.id, userId: recipientId } })
        .catch((error) => console.error("Could not create message receipt", error)),
      prisma.conversation
        .update({ where: { id: conversationId }, data: { updatedAt: new Date() } })
        .catch((error) => console.error("Could not update conversation timestamp", error)),
      prisma.messageWordStat
        .createMany({
          data: [
            { userId: senderId, conversationId, direction: "SENT", wordCount, createdAt: sentAt },
            { userId: recipientId, conversationId, direction: "RECEIVED", wordCount, createdAt: sentAt },
          ],
        })
        .then(async () => {
          try {
            const realtime = getPusher();
            const eventPayload = { conversationId, wordCount, at: sentAt.toISOString() };
            await Promise.all([
              realtime.trigger(`private-user-${senderId}`, "analytics:updated", eventPayload),
              realtime.trigger(`private-user-${recipientId}`, "analytics:updated", eventPayload),
            ]);
          } catch (error) {
            console.error("Analytics saved but realtime update failed", error);
          }
        })
        .catch((error) => console.error("Could not record message word stats", error)),
      prisma.notification
        .create({
          data: {
            recipientId,
            actorId: senderId,
            type: hasMedia ? "media" : "message",
            payload: { conversationId, messageId: created.id },
          },
          select: { id: true, type: true, payload: true, createdAt: true },
        })
        .then(async (notification) => {
          try {
            await getPusher().trigger(`private-user-${recipientId}`, "notification:new", notification);
          } catch (error) {
            console.error("Notification was saved but realtime delivery failed", error);
          }
        })
        .catch((error) => console.error("Could not create message notification", error)),
    ]);
  });

  if (realtimeUnavailable) {
    return Response.json({ message, realtimeUnavailable: true }, { status: 201 });
  }
  return Response.json({ message }, { status: 201 });
}
