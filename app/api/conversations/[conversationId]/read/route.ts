import { auth } from "@/lib/auth";
import { errorResponse } from "@/lib/http";
import { prisma } from "@/lib/prisma";
import { conversationChannel, getPusher } from "@/lib/realtime";

type RouteContext = { params: Promise<{ conversationId: string }> };

export async function POST(_request: Request, { params }: RouteContext) {
  const session = await auth();
  if (!session?.user?.id) return errorResponse("Sign in required.", 401);
  const { conversationId } = await params;

  const membership = await prisma.conversationMember.findUnique({
    where: { userId_conversationId: { userId: session.user.id, conversationId } },
    select: {
      id: true,
      conversation: { select: { status: true, disappearMode: true } },
    },
  });
  if (!membership) {
    return errorResponse("Conversation not found.", 404);
  }
  if (membership.conversation.status !== "ACCEPTED") {
    return errorResponse("This chat request must be approved first.", 403);
  }

  const readAt = new Date();
  await Promise.all([
    prisma.conversationMember.update({
      where: { userId_conversationId: { userId: session.user.id, conversationId } },
      data: { lastReadAt: readAt },
    }),
    prisma.messageReceipt.updateMany({
      where: {
        userId: session.user.id,
        message: { conversationId, senderId: { not: session.user.id } },
        readAt: null,
      },
      data: { readAt },
    }),
  ]);

  let purgedIds: string[] = [];
  const purgeReason = membership.conversation.disappearMode === "AFTER_SEEN" ? "after_seen" : "timer";
  const toPurge = await prisma.message.findMany({
    where: {
      conversationId,
      ...(membership.conversation.disappearMode === "AFTER_SEEN"
        ? {
            OR: [
              { senderId: { not: session.user.id } },
              { expiresAt: { lte: readAt } },
              { deletedAt: { not: null } },
            ],
          }
        : {
            OR: [
              { expiresAt: { lte: readAt } },
              { deletedAt: { not: null } },
            ],
          }),
    },
    select: { id: true },
    take: 500,
  });

  if (toPurge.length) {
    purgedIds = toPurge.map((m) => m.id);
    // Hard-delete so chat is completely cleared with no "This message was deleted" bubbles.
    await prisma.message.deleteMany({ where: { id: { in: purgedIds } } });
  }

  try {
    const realtime = getPusher();
    const events: Promise<unknown>[] = [
      realtime.trigger(conversationChannel(conversationId), "receipt:read", {
        userId: session.user.id,
        readAt,
      }),
    ];
    if (purgedIds.length) {
      events.push(
        realtime.trigger(conversationChannel(conversationId), "messages:purged", {
          conversationId,
          messageIds: purgedIds,
          reason: purgeReason,
        }),
      );
    }
    await Promise.all(events);
  } catch (error) {
    console.error("Messages were marked read but realtime delivery failed", error);
    return Response.json({ readAt, purgedIds, realtimeUnavailable: true });
  }
  return Response.json({ readAt, purgedIds });
}
