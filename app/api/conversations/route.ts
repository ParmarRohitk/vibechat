import { after } from "next/server";
import { auth } from "@/lib/auth";
import { hasPendingDeletionRequest } from "@/lib/account-status";
import { isBlockedBetween } from "@/lib/conversations";
import { errorResponse } from "@/lib/http";
import { prisma } from "@/lib/prisma";
import { checkRateLimit } from "@/lib/rate-limit";
import { getPusher } from "@/lib/realtime";
import { usernameSchema } from "@/lib/username";
import { z } from "zod";

const createSchema = z.object({
  username: usernameSchema,
});

export async function GET(request: Request) {
  const session = await auth();
  if (!session?.user?.id) return errorResponse("Sign in required.", 401);
  const currentUserId = session.user.id;
  after(async () => {
    await prisma.user
      .update({ where: { id: currentUserId }, data: { lastSeenAt: new Date() } })
      .catch(() => undefined);
  });
  const search = new URL(request.url).searchParams.get("search")?.trim().slice(0, 100);
  const normalizedSearch = search?.replace(/^@+/, "").toLowerCase();

  const conversations = await prisma.conversation.findMany({
    where: {
      AND: [
        { members: { some: { userId: session.user.id } } },
        ...(search
          ? [{
              members: {
                some: {
                  userId: { not: session.user.id },
                  user: {
                    OR: [
                      { name: { contains: search, mode: "insensitive" as const } },
                      ...(normalizedSearch ? [{ username: { contains: normalizedSearch, mode: "insensitive" as const } }] : []),
                    ],
                  },
                },
              },
            }]
          : []),
      ],
    },
    include: {
      members: { include: { user: { select: { id: true, name: true, username: true, image: true, lastSeenAt: true } } } },
      messages: {
        where: { deletedAt: null, hiddenFor: { none: { userId: session.user.id } } },
        orderBy: { createdAt: "desc" },
        take: 1,
        include: { sender: { select: { id: true, name: true, username: true } }, attachments: { select: { id: true, fileName: true } } },
      },
    },
    orderBy: { updatedAt: "desc" },
    take: 100,
  });

  const memberIds = conversations
    .map((conversation) => conversation.members.find((member) => member.userId !== session.user.id)?.userId)
    .filter((id): id is string => Boolean(id));
  const blocks = memberIds.length
    ? await prisma.blockedUser.findMany({
        where: {
          OR: [
            { blockerId: session.user.id, blockedId: { in: memberIds } },
            { blockedId: session.user.id, blockerId: { in: memberIds } },
          ],
        },
        select: { blockerId: true, blockedId: true },
      })
    : [];

  const unreadGroups = memberIds.length
    ? await prisma.message.groupBy({
        by: ["conversationId"],
        where: {
          conversationId: { in: conversations.map((conversation) => conversation.id) },
          senderId: { not: session.user.id },
          deletedAt: null,
          hiddenFor: { none: { userId: session.user.id } },
          receipts: { some: { userId: session.user.id, readAt: null } },
        },
        _count: { _all: true },
      })
    : [];
  const unreadCounts = new Map(unreadGroups.map((group) => [group.conversationId, group._count._all]));

  const results = conversations.map((conversation) => {
    const other = conversation.members.find((member) => member.userId !== session.user.id);
    const latest = conversation.messages[0] ?? null;
    return {
      id: conversation.id,
      status: conversation.status,
      requestedById: conversation.requestedById,
      disappearMode: conversation.disappearMode,
      disappearSeconds: conversation.disappearSeconds,
      updatedAt: conversation.updatedAt,
      member: other?.user ?? null,
      lastMessage: latest
        ? {
            id: latest.id,
            body: latest.deletedAt ? "Message deleted" : latest.body,
            senderId: latest.senderId,
            senderName: latest.sender.username ? `@${latest.sender.username}` : latest.sender.name,
            createdAt: latest.createdAt,
            attachments: latest.attachments,
          }
        : null,
      unreadCount: unreadCounts.get(conversation.id) ?? 0,
      blockedByMe: blocks.some((block) => block.blockerId === session.user.id && block.blockedId === other?.userId),
      blockedMe: blocks.some((block) => block.blockedId === session.user.id && block.blockerId === other?.userId),
    };
  });
  return Response.json({ conversations: results });
}

export async function POST(request: Request) {
  const session = await auth();
  if (!session?.user?.id) return errorResponse("Sign in required.", 401);
  if (await hasPendingDeletionRequest(session.user.id)) {
    return errorResponse("Your account is restricted while your deletion request is under review.", 403);
  }
  if (!(await checkRateLimit(`conv-req:${session.user.id}`, 30, 60 * 60 * 1000))) {
    return errorResponse("Too many chat requests. Try again later.", 429);
  }
  const parsed = createSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return errorResponse(parsed.error.issues[0]?.message ?? "Enter a valid username.");
  }

  const me = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { username: true },
  });
  if (!me?.username) {
    return errorResponse("Set your username in Profile settings before sending a chat request.");
  }

  const target = await prisma.user.findFirst({
    where: {
      username: parsed.data.username,
      OR: [
        { emailVerified: { not: null } },
        { accounts: { some: {} } },
      ],
    },
    select: { id: true },
  });
  if (!target) {
    return errorResponse("No VibeChat user was found with that exact username.", 404);
  }
  if (target.id === session.user.id) return errorResponse("You can't send a chat request to yourself.");
  if (await isBlockedBetween(session.user.id, target.id)) {
    return errorResponse("This conversation isn't available.", 403);
  }

  const existing = await prisma.conversation.findFirst({
    where: {
      AND: [
        { members: { some: { userId: session.user.id } } },
        { members: { some: { userId: target.id } } },
        { members: { every: { userId: { in: [session.user.id, target.id] } } } },
      ],
    },
    select: { id: true, status: true, requestedById: true },
  });

  if (existing) {
    if (existing.status === "ACCEPTED" || existing.status === "PENDING") {
      return Response.json({
        id: existing.id,
        status: existing.status,
        requestedById: existing.requestedById,
      });
    }

    const reopened = await prisma.$transaction(async (transaction) => {
      const updated = await transaction.conversation.update({
        where: { id: existing.id },
        data: { status: "PENDING", requestedById: session.user.id, updatedAt: new Date() },
        select: { id: true, status: true, requestedById: true },
      });
      const notification = await transaction.notification.create({
        data: {
          recipientId: target.id,
          actorId: session.user.id,
          type: "chat_request",
          payload: { conversationId: updated.id, username: me.username },
        },
        select: { id: true, type: true, payload: true, createdAt: true },
      });
      return { updated, notification };
    });

    try {
      const realtime = getPusher();
      await Promise.all([
        realtime.trigger(`private-user-${target.id}`, "request:new", { conversationId: reopened.updated.id }),
        realtime.trigger(`private-user-${target.id}`, "notification:new", reopened.notification),
      ]);
    } catch (error) {
      console.error("Chat request was saved but realtime notification failed", error);
    }
    return Response.json(reopened.updated);
  }

  const created = await prisma.$transaction(async (transaction) => {
    const conversation = await transaction.conversation.create({
      data: {
        status: "PENDING",
        requestedById: session.user.id,
        members: {
          create: [{ userId: session.user.id }, { userId: target.id }],
        },
      },
      select: { id: true, status: true, requestedById: true },
    });
    const notification = await transaction.notification.create({
      data: {
        recipientId: target.id,
        actorId: session.user.id,
        type: "chat_request",
        payload: { conversationId: conversation.id, username: me.username },
      },
      select: { id: true, type: true, payload: true, createdAt: true },
    });
    return { conversation, notification };
  });

  try {
    const realtime = getPusher();
    await Promise.all([
      realtime.trigger(`private-user-${target.id}`, "request:new", { conversationId: created.conversation.id }),
      realtime.trigger(`private-user-${target.id}`, "notification:new", created.notification),
    ]);
  } catch (error) {
    console.error("Chat request was created but realtime notification failed", error);
  }

  return Response.json(created.conversation, { status: 201 });
}
