import { HeadObjectCommand } from "@aws-sdk/client-s3";
import { auth } from "@/lib/auth";
import { getConversationMembership, isBlockedBetween } from "@/lib/conversations";
import { errorResponse } from "@/lib/http";
import { prisma } from "@/lib/prisma";
import { conversationChannel, getPusher } from "@/lib/realtime";
import { getStorage } from "@/lib/storage";
import { z } from "zod";
import { checkRateLimit } from "@/lib/rate-limit";

const attachmentSchema = z.object({
  key: z.string().min(1).max(500),
  fileName: z.string().min(1).max(180),
  contentType: z.string().min(1).max(120),
  size: z.number().int().positive().max(15 * 1024 * 1024),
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
  const messages = await prisma.message.findMany({
    where: {
      conversationId,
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
      sender: { select: { id: true, name: true, image: true } },
      replyTo: { select: { id: true, body: true, sender: { select: { name: true } } } },
      attachments: { select: { id: true, fileName: true, contentType: true, size: true } },
      reactions: { select: { id: true, emoji: true, userId: true } },
      receipts: { select: { userId: true, deliveredAt: true, readAt: true } },
    },
  });
  const hasMore = !search && messages.length > 50;
  const page = messages.slice(0, 50);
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
  return Response.json({ messages: page.reverse(), hasMore });
}

export async function POST(request: Request, { params }: RouteContext) {
  const session = await auth();
  if (!session?.user?.id) return errorResponse("Sign in required.", 401);
  const { conversationId } = await params;
  if (!(await checkRateLimit(`message:${session.user.id}`, 60, 60 * 1000))) {
    return errorResponse("You're sending messages too quickly. Try again in a minute.", 429);
  }
  const membership = await getConversationMembership(conversationId, session.user.id);
  if (!membership) {
    return errorResponse("Conversation not found.", 404);
  }
  if (membership.conversation.status !== "ACCEPTED") {
    return errorResponse("This chat request must be approved before sending messages.", 403);
  }
  const members = await prisma.conversationMember.findMany({
    where: { conversationId },
    select: { userId: true },
  });
  const recipient = members.find((member) => member.userId !== session.user.id);
  if (!recipient || (await isBlockedBetween(session.user.id, recipient.userId))) {
    return errorResponse("You can't send messages in this conversation.", 403);
  }

  const parsed = sendSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return errorResponse(parsed.error.issues[0]?.message ?? "Invalid message.");
  if (parsed.data.replyToId) {
    const reply = await prisma.message.findFirst({
      where: { id: parsed.data.replyToId, conversationId, deletedAt: null },
      select: { id: true },
    });
    if (!reply) return errorResponse("The message you're replying to wasn't found.");
  }

  const attachments: z.infer<typeof attachmentSchema>[] = [];
  if (parsed.data.attachments.length) {
    try {
      const { client, bucket } = getStorage();
      for (const attachment of parsed.data.attachments) {
        if (!attachment.key.startsWith(`users/${session.user.id}/`)) {
          return errorResponse("Invalid attachment.");
        }
        const head = await client.send(new HeadObjectCommand({ Bucket: bucket, Key: attachment.key }));
        if (head.ContentLength !== attachment.size || head.ContentType !== attachment.contentType) {
          return errorResponse("The uploaded file did not match its declared details.");
        }
        attachments.push(attachment);
      }
    } catch (error) {
      console.error("Could not verify uploaded attachment", error);
      return errorResponse("The uploaded file could not be verified.", 400);
    }
  }

  const { messageId, notification } = await prisma.$transaction(async (transaction) => {
    const created = await transaction.message.create({
      data: {
        conversationId,
        senderId: session.user.id,
        body: parsed.data.body,
        replyToId: parsed.data.replyToId,
        receipts: { create: members.filter((member) => member.userId !== session.user.id).map((member) => ({ userId: member.userId })) },
        attachments: {
          create: attachments.map((attachment) => ({
            fileName: attachment.fileName,
            contentType: attachment.contentType,
            size: attachment.size,
            storageKey: attachment.key,
          })),
        },
      },
      select: { id: true },
    });
    const notification = await transaction.notification.create({
      data: {
        recipientId: recipient.userId,
        actorId: session.user.id,
        type: "message",
        payload: { conversationId, messageId: created.id },
      },
      select: { id: true, type: true, payload: true, createdAt: true },
    });
    await transaction.conversation.update({ where: { id: conversationId }, data: { updatedAt: new Date() } });
    return { messageId: created.id, notification };
  });
  const message = await prisma.message.findUniqueOrThrow({
    where: { id: messageId },
    include: {
      sender: { select: { id: true, name: true, image: true } },
      replyTo: { select: { id: true, body: true, sender: { select: { name: true } } } },
      attachments: { select: { id: true, fileName: true, contentType: true, size: true } },
      reactions: { select: { id: true, emoji: true, userId: true } },
      receipts: { select: { userId: true, deliveredAt: true, readAt: true } },
    },
  });
  try {
    const realtime = getPusher();
    await Promise.all([
      realtime.trigger(conversationChannel(conversationId), "message:new", message),
      realtime.trigger(`private-user-${recipient.userId}`, "notification:new", notification),
    ]);
  } catch (error) {
    console.error("Message was saved but realtime delivery failed", error);
    return Response.json({ message, realtimeUnavailable: true }, { status: 201 });
  }
  return Response.json({ message }, { status: 201 });
}
