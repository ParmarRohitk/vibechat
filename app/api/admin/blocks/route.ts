import { z } from "zod";
import { getAdminSession } from "@/lib/admin";
import { errorResponse } from "@/lib/http";
import { prisma } from "@/lib/prisma";

const schema = z.object({
  blockerId: z.string().min(1),
  blockedId: z.string().min(1),
});

export async function DELETE(request: Request) {
  const admin = await getAdminSession();
  if (!admin) return errorResponse("Admin authentication required.", 401);

  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return errorResponse("Invalid block pair.");

  await prisma.blockedUser.deleteMany({
    where: {
      blockerId: parsed.data.blockerId,
      blockedId: parsed.data.blockedId,
    },
  });
  return Response.json({ unblocked: true });
}
