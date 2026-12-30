import { z } from "zod";
import { auth } from "@/lib/auth";
import { hasPendingDeletionRequest } from "@/lib/account-status";
import { isBlockedBetween } from "@/lib/conversations";
import { errorResponse } from "@/lib/http";
import { prisma } from "@/lib/prisma";
import { checkRateLimit } from "@/lib/rate-limit";
import { getPusher } from "@/lib/realtime";

type RouteContext = { params: Promise<{ conversationId: string }> };

const signalSchema = z.object({
  callId: z.string().min(4).max(64),
  type: z.enum(["offer", "answer", "ice", "reject", "end", "busy"]),
  callType: z.enum(["voice", "video"]).optional(),
  sdp: z
    .object({
      type: z.enum(["offer", "answer"]),
      sdp: z.string().max(65536).optional(),
    })
    .optional(),
  candidate: z
    .object({
      candidate: z.string().max(4096),
      sdpMid: z.string().nullable().optional(),
      sdpMLineIndex: z.number().nullable().optional(),
      usernameFragment: z.string().nullable().optional(),
    })
    .optional(),
});

export async function POST(request: Request, { params }: RouteContext) {
  const [session, { conversationId }, rawBody] = await Promise.all([
    auth(),
    params,
    request.json().catch(() => null),
  ]);
  if (!session?.user?.id) return errorResponse("Sign in required.", 401);

  const parsed = signalSchema.safeParse(rawBody);
  if (!parsed.success) return errorResponse("Invalid call signal.");

  const [allowed, locked, conversation] = await Promise.all([
    checkRateLimit(`call:${session.user.id}`, 300, 60 * 1000),
    hasPendingDeletionRequest(session.user.id),
    prisma.conversation.findUnique({
      where: { id: conversationId },
      select: {
        status: true,
        members: {
          select: {
            userId: true,
            user: { select: { id: true, name: true, username: true, image: true } },
          },
        },
      },
    }),
  ]);

  if (locked) {
    return errorResponse("Your account is restricted while your deletion request is under review.", 403);
  }
  if (!allowed) {
    return errorResponse("Too many call signals. Please try again shortly.", 429);
  }
  if (!conversation) return errorResponse("Conversation not found.", 404);

  const senderMember = conversation.members.find((m) => m.userId === session.user.id);
  const recipientMember = conversation.members.find((m) => m.userId !== session.user.id);
  if (!senderMember || !recipientMember) {
    return errorResponse("Conversation not found.", 404);
  }
  if (conversation.status !== "ACCEPTED") {
    return errorResponse("This chat request must be approved before calling.", 403);
  }
  if (await isBlockedBetween(session.user.id, recipientMember.userId)) {
    return errorResponse("Calling is unavailable in this conversation.", 403);
  }

  try {
    await getPusher().trigger(`private-user-${recipientMember.userId}`, "call:signal", {
      conversationId,
      callId: parsed.data.callId,
      type: parsed.data.type,
      callType: parsed.data.callType ?? "voice",
      sdp: parsed.data.sdp,
      candidate: parsed.data.candidate,
      from: {
        id: senderMember.user.id,
        name: senderMember.user.name,
        username: senderMember.user.username,
        image: senderMember.user.image,
      },
    });
  } catch (error) {
    console.error("Could not send call signal", error);
    return errorResponse("Calling service is temporarily unavailable.", 503);
  }

  return Response.json({ ok: true });
}
