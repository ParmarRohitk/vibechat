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
  if (!membership) return errorResponse("Conversation not found.", 404);
  if (membership.conversation.status !== "ACCEPTED") {
    return Response.json({ purgedIds: [] });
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

  if (!expired.length) {
    return Response.json({ purgedIds: [] });
  }

  const purgedIds = expired.map((m) => m.id);
  // Hard-delete so messages are completely cleared from chat (no placeholder bubbles).
  await prisma.message.deleteMany({ where: { id: { in: purgedIds } } });

  try {
    await getPusher().trigger(conversationChannel(conversationId), "messages:purged", {
      conversationId,
      messageIds: purgedIds,
      reason: "timer",
    });
  } catch (error) {
    console.error("Expired messages purged but realtime notification failed", error);
  }

  return Response.json({ purgedIds });
}
