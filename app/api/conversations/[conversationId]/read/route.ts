import { auth } from "@/lib/auth";
import { getConversationMembership } from "@/lib/conversations";
import { errorResponse } from "@/lib/http";
import { prisma } from "@/lib/prisma";
import { conversationChannel, getPusher } from "@/lib/realtime";

type RouteContext = { params: Promise<{ conversationId: string }> };

export async function POST(_request: Request, { params }: RouteContext) {
  const session = await auth();
  if (!session?.user?.id) return errorResponse("Sign in required.", 401);
  const { conversationId } = await params;
  const membership = await getConversationMembership(conversationId, session.user.id);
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
  try {
    await getPusher().trigger(conversationChannel(conversationId), "receipt:read", {
      userId: session.user.id,
      readAt,
    });
  } catch (error) {
    console.error("Messages were marked read but realtime delivery failed", error);
    return Response.json({ readAt, realtimeUnavailable: true });
  }
  return Response.json({ readAt });
}
