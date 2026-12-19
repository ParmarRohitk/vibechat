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
      expiresAt: { lte: now },
      deletedAt: null,
    },
    select: { id: true },
    take: 200,
  });

  if (!expired.length) {
    return Response.json({ purgedIds: [] });
  }

  const purgedIds = expired.map((m) => m.id);
  await Promise.all([
    prisma.attachment.deleteMany({ where: { messageId: { in: purgedIds } } }),
    prisma.message.updateMany({
      where: { id: { in: purgedIds } },
      data: { body: "", deletedAt: now, editedAt: null, expiresAt: null },
    }),
  ]);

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
