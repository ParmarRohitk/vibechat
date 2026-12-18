import { getAdminSession } from "@/lib/admin";
import { errorResponse } from "@/lib/http";
import { prisma } from "@/lib/prisma";

type RouteContext = { params: Promise<{ messageId: string }> };

export async function DELETE(_request: Request, { params }: RouteContext) {
  const admin = await getAdminSession();
  if (!admin) return errorResponse("Admin authentication required.", 401);

  const { messageId } = await params;
  const existing = await prisma.message.findUnique({
    where: { id: messageId },
    select: { id: true },
  });
  if (!existing) return errorResponse("Message not found.", 404);

  await prisma.message.delete({ where: { id: messageId } });
  return Response.json({ deleted: true, id: messageId });
}
