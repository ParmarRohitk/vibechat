import { getAdminSession } from "@/lib/admin";
import { invalidateAuthVersionCache } from "@/lib/auth";
import { errorResponse } from "@/lib/http";
import { prisma } from "@/lib/prisma";

type RouteContext = { params: Promise<{ userId: string }> };

export async function DELETE(_request: Request, { params }: RouteContext) {
  const admin = await getAdminSession();
  if (!admin) return errorResponse("Admin authentication required.", 401);

  const { userId } = await params;
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, email: true, username: true },
  });
  if (!user) return errorResponse("User not found.", 404);

  const memberships = await prisma.conversationMember.findMany({
    where: { userId },
    select: { conversationId: true },
  });
  const conversationIds = memberships.map((m) => m.conversationId);

  await prisma.$transaction(async (tx) => {
    if (conversationIds.length > 0) {
      await tx.conversation.deleteMany({ where: { id: { in: conversationIds } } });
    }
    await tx.user.delete({ where: { id: userId } });
  });

  invalidateAuthVersionCache(userId);
  return Response.json({ deleted: true, id: userId });
}
