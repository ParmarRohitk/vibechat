import { auth } from "@/lib/auth";
import { isConversationMember } from "@/lib/conversations";
import { errorResponse } from "@/lib/http";
import { prisma } from "@/lib/prisma";
import { conversationChannel, getPusher } from "@/lib/realtime";

type RouteContext = { params: Promise<{ conversationId: string }> };

export async function DELETE(_request: Request, { params }: RouteContext) {
  const session = await auth();
  if (!session?.user?.id) return errorResponse("Sign in required.", 401);
  const { conversationId } = await params;
  if (!(await isConversationMember(conversationId, session.user.id))) {
    return errorResponse("Conversation not found.", 404);
  }
  try {
    await getPusher().trigger(conversationChannel(conversationId), "conversation:deleted", {
      conversationId,
    });
  } catch (error) {
    console.error("Could not notify conversation members before deletion", error);
  }
  await prisma.conversation.delete({ where: { id: conversationId } });
  return Response.json({ deleted: true });
}
