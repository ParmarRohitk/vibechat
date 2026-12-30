import { auth } from "@/lib/auth";
import { isConversationMember } from "@/lib/conversations";
import { errorResponse } from "@/lib/http";
import { prisma } from "@/lib/prisma";
import { conversationChannel, getPusher } from "@/lib/realtime";
import { z } from "zod";

type RouteContext = { params: Promise<{ messageId: string }> };
const editSchema = z.object({ body: z.string().trim().min(1).max(5000) });

export async function PATCH(request: Request, { params }: RouteContext) {
  const session = await auth();
  if (!session?.user?.id) return errorResponse("Sign in required.", 401);
  const { messageId } = await params;
  const parsed = editSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return errorResponse("Message must contain up to 5,000 characters.");

  const message = await prisma.message.findUnique({ where: { id: messageId } });
  if (!message || message.senderId !== session.user.id || message.deletedAt) {
    return errorResponse("Message not found.", 404);
  }
  const updated = await prisma.message.update({
    where: { id: messageId },
    data: { body: parsed.data.body, editedAt: new Date() },
    include: { sender: { select: { id: true, name: true, username: true, image: true } } },
  });
  try {
    await getPusher().trigger(conversationChannel(message.conversationId), "message:updated", updated);
  } catch (error) {
    console.error("Message was edited but realtime delivery failed", error);
    return Response.json({ message: updated, realtimeUnavailable: true });
  }
  return Response.json({ message: updated });
}

export async function DELETE(request: Request, { params }: RouteContext) {
  const session = await auth();
  if (!session?.user?.id) return errorResponse("Sign in required.", 401);
  const { messageId } = await params;
  const scope = new URL(request.url).searchParams.get("scope") === "me" ? "me" : "everyone";

  const message = await prisma.message.findUnique({
    where: { id: messageId },
    select: { id: true, conversationId: true, senderId: true, deletedAt: true },
  });
  if (!message || message.deletedAt) {
    return errorResponse("Message not found.", 404);
  }

  if (scope === "me") {
    const isMember = await isConversationMember(message.conversationId, session.user.id);
    if (!isMember) return errorResponse("Message not found.", 404);

    await prisma.messageHidden.upsert({
      where: {
        messageId_userId: { messageId: message.id, userId: session.user.id },
      },
      create: { messageId: message.id, userId: session.user.id },
      update: {},
    });

    try {
      await getPusher().trigger(`private-user-${session.user.id}`, "message:hidden", {
        conversationId: message.conversationId,
        messageId: message.id,
      });
    } catch (error) {
      console.error("Message hidden for user but realtime sync failed", error);
      return Response.json({ deleted: true, scope: "me", realtimeUnavailable: true });
    }
    return Response.json({ deleted: true, scope: "me" });
  }

  if (message.senderId !== session.user.id) {
    return errorResponse("Only the sender can delete a message for everyone.", 403);
  }

  await prisma.message.delete({ where: { id: messageId } });
  try {
    await getPusher().trigger(conversationChannel(message.conversationId), "messages:purged", {
      conversationId: message.conversationId,
      messageIds: [message.id],
      reason: "deleted",
    });
  } catch (error) {
    console.error("Message was deleted but realtime delivery failed", error);
    return Response.json({ deleted: true, scope: "everyone", realtimeUnavailable: true });
  }
  return Response.json({ deleted: true, scope: "everyone" });
}
