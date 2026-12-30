import { auth } from "@/lib/auth";
import { errorResponse } from "@/lib/http";
import { prisma } from "@/lib/prisma";

export async function GET() {
  const session = await auth();
  if (!session?.user?.id) return errorResponse("Sign in required.", 401);

  // Only return unread notifications so read notifications never linger in history.
  const notifications = await prisma.notification.findMany({
    where: { recipientId: session.user.id, readAt: null },
    orderBy: { createdAt: "desc" },
    take: 30,
    include: { actor: { select: { name: true, username: true, image: true } } },
  });

  return Response.json({ notifications, unreadCount: notifications.length });
}

export async function POST() {
  const session = await auth();
  if (!session?.user?.id) return errorResponse("Sign in required.", 401);

  // Clear read notifications permanently from history once viewed.
  await prisma.notification.deleteMany({
    where: { recipientId: session.user.id },
  });

  return Response.json({ cleared: true });
}
