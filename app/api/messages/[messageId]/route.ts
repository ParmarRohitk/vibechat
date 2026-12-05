import { auth } from "@/lib/auth";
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
    include: { sender: { select: { id: true, name: true, image: true } } },
  });
  try {
    await getPusher().trigger(conversationChannel(message.conversationId), "message:updated", updated);
  } catch (error) {
    console.error("Message was edited but realtime delivery failed", error);
    return Response.json({ message: updated, realtimeUnavailable: true });
  }
  return Response.json({ message: updated });
}

export async function DELETE(_request: Request, { params }: RouteContext) {
  const session = await auth();
  if (!session?.user?.id) return errorResponse("Sign in required.", 401);
  const { messageId } = await params;
  const message = await prisma.message.findUnique({ where: { id: messageId } });
  if (!message || message.senderId !== session.user.id || message.deletedAt) {
    return errorResponse("Message not found.", 404);
  }
  await prisma.message.update({
    where: { id: messageId },
    data: { body: "", deletedAt: new Date(), editedAt: null },
  });
  try {
    await getPusher().trigger(conversationChannel(message.conversationId), "message:deleted", {
      id: message.id,
      conversationId: message.conversationId,
    });
  } catch (error) {
    console.error("Message was deleted but realtime delivery failed", error);
    return Response.json({ deleted: true, realtimeUnavailable: true });
  }
  return Response.json({ deleted: true });
}
