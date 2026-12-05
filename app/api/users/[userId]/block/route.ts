import { auth } from "@/lib/auth";
import { errorResponse } from "@/lib/http";
import { prisma } from "@/lib/prisma";

type RouteContext = { params: Promise<{ userId: string }> };

export async function POST(_request: Request, { params }: RouteContext) {
  const session = await auth();
  if (!session?.user?.id) return errorResponse("Sign in required.", 401);
  const { userId } = await params;
  if (userId === session.user.id) return errorResponse("You can't block yourself.");
  const target = await prisma.user.findUnique({ where: { id: userId }, select: { id: true } });
  if (!target) return errorResponse("User not found.", 404);
  await prisma.blockedUser.upsert({
    where: { blockerId_blockedId: { blockerId: session.user.id, blockedId: userId } },
    create: { blockerId: session.user.id, blockedId: userId },
    update: {},
  });
  return Response.json({ blocked: true });
}

export async function DELETE(_request: Request, { params }: RouteContext) {
  const session = await auth();
  if (!session?.user?.id) return errorResponse("Sign in required.", 401);
  const { userId } = await params;
  await prisma.blockedUser.deleteMany({
    where: { blockerId: session.user.id, blockedId: userId },
  });
  return Response.json({ blocked: false });
}
