import { auth } from "@/lib/auth";
import { getConversationMembership } from "@/lib/conversations";
import { errorResponse } from "@/lib/http";
import { prisma } from "@/lib/prisma";
import { checkRateLimit } from "@/lib/rate-limit";
import { conversationChannel, getPusher } from "@/lib/realtime";
import { z } from "zod";

type RouteContext = { params: Promise<{ conversationId: string }> };

const settingsSchema = z
  .object({
    disappearMode: z.enum(["OFF", "AFTER_SEEN", "TIMER"]),
    disappearSeconds: z.number().int().min(5).max(604800).nullable().optional(),
  })
  .refine(
    (data) => data.disappearMode !== "TIMER" || (typeof data.disappearSeconds === "number" && data.disappearSeconds >= 5),
    { message: "Choose a timer between 5 seconds and 7 days." },
  );

export async function PATCH(request: Request, { params }: RouteContext) {
  const session = await auth();
  if (!session?.user?.id) return errorResponse("Sign in required.", 401);
  if (!(await checkRateLimit(`conv-settings:${session.user.id}`, 30, 60 * 1000))) {
    return errorResponse("Too many setting updates. Try again in a moment.", 429);
  }

  const { conversationId } = await params;
  const membership = await getConversationMembership(conversationId, session.user.id);
  if (!membership) return errorResponse("Conversation not found.", 404);
  if (membership.conversation.status !== "ACCEPTED") {
    return errorResponse("This chat request must be approved first.", 403);
  }

  const parsed = settingsSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return errorResponse(parsed.error.issues[0]?.message ?? "Invalid message settings.");
  }

  const disappearMode = parsed.data.disappearMode;
  const disappearSeconds = disappearMode === "TIMER" ? (parsed.data.disappearSeconds ?? 60) : null;

  const updated = await prisma.conversation.update({
    where: { id: conversationId },
    data: { disappearMode, disappearSeconds },
    select: { id: true, disappearMode: true, disappearSeconds: true },
  });

  try {
    await getPusher().trigger(conversationChannel(conversationId), "conversation:settings", {
      conversationId: updated.id,
      disappearMode: updated.disappearMode,
      disappearSeconds: updated.disappearSeconds,
      updatedBy: session.user.name ?? "Someone",
    });
  } catch (error) {
    console.error("Message settings updated but realtime broadcast failed", error);
  }

  return Response.json(updated);
}
