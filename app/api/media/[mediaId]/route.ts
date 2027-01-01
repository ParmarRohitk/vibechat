import { after } from "next/server";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { errorResponse } from "@/lib/http";
import { deleteS3ObjectWithRetry } from "@/lib/media/constants";
import { prisma } from "@/lib/prisma";
import { conversationChannel, getPusher } from "@/lib/realtime";

const patchSchema = z.object({
  bookmarked: z.boolean(),
});

type RouteContext = { params: Promise<{ mediaId: string }> };

export async function PATCH(request: Request, { params }: RouteContext) {
  const session = await auth();
  if (!session?.user?.id) return errorResponse("Sign in required.", 401);
  const { mediaId } = await params;

  const parsed = patchSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return errorResponse("Invalid bookmark request.", 400);

  const target = await prisma.mediaItem.findUnique({
    where: { id: mediaId },
    select: { id: true, ownerId: true },
  });
  if (!target || target.ownerId !== session.user.id) {
    return errorResponse("Media item not found.", 404);
  }

  const updated = await prisma.mediaItem.update({
    where: { id: mediaId },
    data: { bookmarkedAt: parsed.data.bookmarked ? new Date() : null },
    select: { id: true, bookmarkedAt: true },
  });

  return Response.json({
    id: updated.id,
    bookmarked: Boolean(updated.bookmarkedAt),
    bookmarkedAt: updated.bookmarkedAt,
  });
}

export async function DELETE(_request: Request, { params }: RouteContext) {
  const session = await auth();
  if (!session?.user?.id) return errorResponse("Sign in required.", 401);
  const { mediaId } = await params;

  const target = await prisma.mediaItem.findUnique({
    where: { id: mediaId },
    select: {
      id: true,
      ownerId: true,
      attachmentId: true,
      s3Key: true,
      messageId: true,
      conversationId: true,
    },
  });
  if (!target || target.ownerId !== session.user.id) {
    return errorResponse("Media item not found.", 404);
  }

  // Delete both participants' MediaItem rows, ViewSessions, and related message in one transaction.
  const relatedItems = await prisma.mediaItem.findMany({
    where: { s3Key: target.s3Key },
    select: { id: true, messageId: true, conversationId: true },
  });
  const mediaItemIds = relatedItems.map((item) => item.id);
  const messageIds = Array.from(
    new Set(relatedItems.map((item) => item.messageId).filter((id): id is string => Boolean(id))),
  );
  const conversationIds = Array.from(
    new Set(relatedItems.map((item) => item.conversationId).filter((id): id is string => Boolean(id))),
  );

  await prisma.$transaction(async (tx) => {
    await tx.viewSession.deleteMany({ where: { mediaItemId: { in: mediaItemIds } } });
    await tx.mediaItem.deleteMany({ where: { id: { in: mediaItemIds } } });
    if (messageIds.length > 0) {
      await tx.message.deleteMany({ where: { id: { in: messageIds } } });
    }
  });

  // Trigger S3 deletion and realtime purge after database commit.
  const s3Key = target.s3Key;
  after(async () => {
    await deleteS3ObjectWithRetry(s3Key, 3);
    if (messageIds.length > 0 && conversationIds.length > 0) {
      try {
        const pusher = getPusher();
        await Promise.all(
          conversationIds.map((conversationId) =>
            pusher.trigger(conversationChannel(conversationId), "messages:purged", { messageIds }),
          ),
        );
      } catch (error) {
        console.error("Failed to broadcast media deletion purge", error);
      }
    }
  });

  return Response.json({
    deleted: true,
    removedMediaCount: mediaItemIds.length,
    s3Scheduled: true,
  });
}
