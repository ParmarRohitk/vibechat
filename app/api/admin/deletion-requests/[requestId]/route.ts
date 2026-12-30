import { z } from "zod";
import { getAdminSession } from "@/lib/admin";
import { invalidateAuthVersionCache } from "@/lib/auth";
import { errorResponse } from "@/lib/http";
import { prisma } from "@/lib/prisma";

type RouteContext = { params: Promise<{ requestId: string }> };

const actionSchema = z.object({
  action: z.enum(["message", "approve", "reject"]),
  message: z.string().trim().max(1000).optional(),
});

export async function POST(request: Request, { params }: RouteContext) {
  const admin = await getAdminSession();
  if (!admin) return errorResponse("Admin authentication required.", 401);

  const { requestId } = await params;
  const parsed = actionSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return errorResponse(parsed.error.issues[0]?.message ?? "Invalid action.");
  }

  const existing = await prisma.accountDeletionRequest.findUnique({
    where: { id: requestId },
    select: { id: true, userId: true, status: true },
  });
  if (!existing) return errorResponse("Deletion request not found.", 404);

  if (parsed.data.action === "message") {
    const body = parsed.data.message?.trim();
    if (!body) return errorResponse("Write a message to send to the user.");
    const [created] = await Promise.all([
      prisma.deletionRequestMessage.create({
        data: {
          requestId: existing.id,
          senderRole: "ADMIN",
          body,
        },
        select: { id: true, senderRole: true, body: true, createdAt: true },
      }),
      prisma.accountDeletionRequest.update({
        where: { id: existing.id },
        data: { updatedAt: new Date() },
      }),
    ]);
    return Response.json({ message: created }, { status: 201 });
  }

  if (parsed.data.action === "reject") {
    const body = parsed.data.message?.trim();
    await prisma.$transaction(async (tx) => {
      await tx.accountDeletionRequest.update({
        where: { id: existing.id },
        data: { status: "REJECTED", reviewedAt: new Date() },
      });
      if (body) {
        await tx.deletionRequestMessage.create({
          data: {
            requestId: existing.id,
            senderRole: "ADMIN",
            body,
          },
        });
      }
    });
    return Response.json({ status: "REJECTED", id: existing.id });
  }

  // Approve: permanently delete the user account and all of their conversations & messages.
  const memberships = await prisma.conversationMember.findMany({
    where: { userId: existing.userId },
    select: { conversationId: true },
  });
  const conversationIds = memberships.map((m) => m.conversationId);

  await prisma.$transaction(async (tx) => {
    if (conversationIds.length > 0) {
      await tx.conversation.deleteMany({ where: { id: { in: conversationIds } } });
    }
    await tx.user.delete({ where: { id: existing.userId } });
  });

  invalidateAuthVersionCache(existing.userId);
  return Response.json({ status: "APPROVED", deletedUserId: existing.userId });
}
