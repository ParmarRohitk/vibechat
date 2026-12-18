import { z } from "zod";
import { getAdminSession } from "@/lib/admin";
import { errorResponse } from "@/lib/http";
import { prisma } from "@/lib/prisma";

type RouteContext = { params: Promise<{ conversationId: string }> };

const patchSchema = z.object({
  status: z.enum(["PENDING", "ACCEPTED", "DECLINED"]),
});

export async function PATCH(request: Request, { params }: RouteContext) {
  const admin = await getAdminSession();
  if (!admin) return errorResponse("Admin authentication required.", 401);

  const { conversationId } = await params;
  const parsed = patchSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return errorResponse("Invalid status value.");

  const existing = await prisma.conversation.findUnique({
    where: { id: conversationId },
    select: { id: true },
  });
  if (!existing) return errorResponse("Conversation not found.", 404);

  const updated = await prisma.conversation.update({
    where: { id: conversationId },
    data: { status: parsed.data.status, updatedAt: new Date() },
    select: { id: true, status: true },
  });
  return Response.json(updated);
}

export async function DELETE(_request: Request, { params }: RouteContext) {
  const admin = await getAdminSession();
  if (!admin) return errorResponse("Admin authentication required.", 401);

  const { conversationId } = await params;
  const existing = await prisma.conversation.findUnique({
    where: { id: conversationId },
    select: { id: true },
  });
  if (!existing) return errorResponse("Conversation not found.", 404);

  await prisma.conversation.delete({ where: { id: conversationId } });
  return Response.json({ deleted: true, id: conversationId });
}
