import { auth } from "@/lib/auth";
import { isBlockedBetween } from "@/lib/conversations";
import { errorResponse } from "@/lib/http";
import { prisma } from "@/lib/prisma";
import { z } from "zod";

const createSchema = z.object({
  email: z.string().trim().email().max(254),
});

export async function GET(request: Request) {
  const session = await auth();
  if (!session?.user?.id) return errorResponse("Sign in required.", 401);
  const search = new URL(request.url).searchParams.get("search")?.trim().slice(0, 100);

  const conversations = await prisma.conversation.findMany({
    where: {
      AND: [
        { members: { some: { userId: session.user.id } } },
        ...(search
          ? [{
              members: {
                some: {
                  userId: { not: session.user.id },
                  user: { name: { contains: search, mode: "insensitive" as const } },
                },
              },
            }]
          : []),
      ],
    },
    include: {
      members: { include: { user: { select: { id: true, name: true, image: true, lastSeenAt: true } } } },
      messages: {
        orderBy: { createdAt: "desc" },
        take: 1,
        include: { sender: { select: { id: true, name: true } }, attachments: { select: { id: true, fileName: true } } },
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
      updatedAt: conversation.updatedAt,
      member: other?.user ?? null,
      lastMessage: latest
        ? {
            id: latest.id,
            body: latest.deletedAt ? "Message deleted" : latest.body,
            senderId: latest.senderId,
            senderName: latest.sender.name,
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
  const parsed = createSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return errorResponse("Enter a valid email address.");
  const email = parsed.data.email.toLowerCase();
  const target = await prisma.user.findUnique({
    where: { email },
    select: { id: true, emailVerified: true },
  });
  if (!target?.emailVerified) return errorResponse("No verified VibeChat user was found with that email.", 404);
  if (target.id === session.user.id) return errorResponse("You can't start a conversation with yourself.");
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
    select: { id: true },
  });
  if (existing) return Response.json({ id: existing.id });

  const conversation = await prisma.conversation.create({
    data: {
      members: {
        create: [{ userId: session.user.id }, { userId: target.id }],
      },
    },
    select: { id: true },
  });
  return Response.json(conversation, { status: 201 });
}
