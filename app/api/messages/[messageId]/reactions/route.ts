import { auth } from "@/lib/auth";
import { isConversationMember } from "@/lib/conversations";
import { errorResponse } from "@/lib/http";
import { prisma } from "@/lib/prisma";
import { conversationChannel, getPusher } from "@/lib/realtime";
import { z } from "zod";

type RouteContext = { params: Promise<{ messageId: string }> };
const schema = z.object({ emoji: z.string().min(1).max(32) });

export async function POST(request: Request, { params }: RouteContext) {
  const session = await auth();
  if (!session?.user?.id) return errorResponse("Sign in required.", 401);
  const { messageId } = await params;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return errorResponse("Invalid reaction.");
  const message = await prisma.message.findUnique({
    where: { id: messageId },
    select: { id: true, conversationId: true, deletedAt: true },
  });
  if (!message || message.deletedAt || !(await isConversationMember(message.conversationId, session.user.id))) {
    return errorResponse("Message not found.", 404);
  }

  const where = {
    messageId_userId_emoji: { messageId, userId: session.user.id, emoji: parsed.data.emoji },
  };
  const existing = await prisma.messageReaction.findUnique({ where });
  const reaction = existing
    ? (await prisma.messageReaction.delete({ where })).emoji
    : (
        await prisma.messageReaction.create({
          data: { messageId, userId: session.user.id, emoji: parsed.data.emoji },
        })
      ).emoji;
  const added = !existing;
  try {
    await getPusher().trigger(conversationChannel(message.conversationId), "reaction:changed", {
      messageId,
      userId: session.user.id,
      emoji: reaction,
      added,
    });
  } catch (error) {
    console.error("Reaction was saved but realtime delivery failed", error);
    return Response.json({ added, realtimeUnavailable: true });
  }
  return Response.json({ added });
}
