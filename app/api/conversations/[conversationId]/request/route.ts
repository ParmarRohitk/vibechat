import { auth } from "@/lib/auth";
import { getConversationMembership, isBlockedBetween } from "@/lib/conversations";
import { errorResponse } from "@/lib/http";
import { prisma } from "@/lib/prisma";
import { checkRateLimit } from "@/lib/rate-limit";
import { getPusher } from "@/lib/realtime";
import { z } from "zod";

type RouteContext = { params: Promise<{ conversationId: string }> };

const actionSchema = z.object({
  action: z.enum(["accept", "decline", "cancel"]),
});

export async function POST(request: Request, { params }: RouteContext) {
  const session = await auth();
  if (!session?.user?.id) return errorResponse("Sign in required.", 401);
  if (!(await checkRateLimit(`conv-req-action:${session.user.id}`, 60, 15 * 60 * 1000))) {
    return errorResponse("Too many actions. Try again shortly.", 429);
  }
  const { conversationId } = await params;

  const parsed = actionSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return errorResponse("Invalid request action.");

  const membership = await getConversationMembership(conversationId, session.user.id);
  if (!membership) return errorResponse("Conversation not found.", 404);

  const { status, requestedById } = membership.conversation;
  if (status !== "PENDING") {
    return errorResponse("This request has already been handled.", 409);
  }

  const members = await prisma.conversationMember.findMany({
    where: { conversationId },
    select: { userId: true },
  });
  const other = members.find((member) => member.userId !== session.user.id);

  if (parsed.data.action === "cancel") {
    if (requestedById !== session.user.id) {
      return errorResponse("Only the sender can cancel this request.", 403);
    }
    await prisma.conversation.delete({ where: { id: conversationId } });
    if (other) {
      try {
        await getPusher().trigger(`private-user-${other.userId}`, "request:updated", {
          conversationId,
          status: "CANCELLED",
        });
      } catch (error) {
        console.error("Request cancelled but realtime update failed", error);
      }
    }
    return Response.json({ status: "CANCELLED" });
  }

  if (requestedById === session.user.id) {
    return errorResponse("Wait for the recipient to approve or decline your request.", 403);
  }

  if (parsed.data.action === "accept") {
    if (other && (await isBlockedBetween(session.user.id, other.userId))) {
      return errorResponse("This conversation isn't available.", 403);
    }

    const result = await prisma.$transaction(async (transaction) => {
      const updated = await transaction.conversation.update({
        where: { id: conversationId },
        data: { status: "ACCEPTED", updatedAt: new Date() },
        select: { id: true, status: true },
      });
      const notification = requestedById
        ? await transaction.notification.create({
            data: {
              recipientId: requestedById,
              actorId: session.user.id,
              type: "request_accepted",
              payload: { conversationId },
            },
            select: { id: true, type: true, payload: true, createdAt: true },
          })
        : null;
      return { updated, notification };
    });

    try {
      const realtime = getPusher();
      const events: Promise<unknown>[] = [
        realtime.trigger(`private-user-${session.user.id}`, "request:updated", {
          conversationId,
          status: "ACCEPTED",
        }),
      ];
      if (requestedById) {
        events.push(
          realtime.trigger(`private-user-${requestedById}`, "request:updated", {
            conversationId,
            status: "ACCEPTED",
          }),
        );
        if (result.notification) {
          events.push(
            realtime.trigger(`private-user-${requestedById}`, "notification:new", result.notification),
          );
        }
      }
      await Promise.all(events);
    } catch (error) {
      console.error("Request accepted but realtime update failed", error);
    }

    return Response.json(result.updated);
  }

  const declined = await prisma.conversation.update({
    where: { id: conversationId },
    data: { status: "DECLINED", updatedAt: new Date() },
    select: { id: true, status: true },
  });

  try {
    const realtime = getPusher();
    const events: Promise<unknown>[] = [
      realtime.trigger(`private-user-${session.user.id}`, "request:updated", {
        conversationId,
        status: "DECLINED",
      }),
    ];
    if (requestedById) {
      events.push(
        realtime.trigger(`private-user-${requestedById}`, "request:updated", {
          conversationId,
          status: "DECLINED",
        }),
      );
    }
    await Promise.all(events);
  } catch (error) {
    console.error("Request declined but realtime update failed", error);
  }

  return Response.json(declined);
}
