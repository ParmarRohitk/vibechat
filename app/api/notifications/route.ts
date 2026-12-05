import { auth } from "@/lib/auth";
import { errorResponse } from "@/lib/http";
import { prisma } from "@/lib/prisma";

export async function GET() {
  const session = await auth();
  if (!session?.user?.id) return errorResponse("Sign in required.", 401);
  const [notifications, unreadCount] = await Promise.all([
    prisma.notification.findMany({
      where: { recipientId: session.user.id },
      orderBy: { createdAt: "desc" },
      take: 30,
      include: { actor: { select: { name: true, image: true } } },
    }),
    prisma.notification.count({ where: { recipientId: session.user.id, readAt: null } }),
  ]);
  return Response.json({ notifications, unreadCount });
}

export async function POST() {
  const session = await auth();
  if (!session?.user?.id) return errorResponse("Sign in required.", 401);
  await prisma.notification.updateMany({
    where: { recipientId: session.user.id, readAt: null },
    data: { readAt: new Date() },
  });
  return Response.json({ read: true });
}
