import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { errorResponse } from "@/lib/http";
import { usernameSchema } from "@/lib/username";

export async function GET(request: Request) {
  const session = await auth();
  if (!session?.user?.id) return errorResponse("Sign in required.", 401);
  const rawQuery = new URL(request.url).searchParams.get("q") ?? "";
  const parsed = usernameSchema.safeParse(rawQuery);
  if (!parsed.success) return Response.json({ users: [] });

  const user = await prisma.user.findFirst({
    where: {
      username: parsed.data,
      id: { not: session.user.id },
      OR: [
        { emailVerified: { not: null } },
        { accounts: { some: {} } },
      ],
      NOT: {
        OR: [
          { blocks: { some: { blockedId: session.user.id } } },
          { blockedBy: { some: { blockerId: session.user.id } } },
        ],
      },
    },
    select: { id: true, name: true, username: true, bio: true, image: true },
  });
  if (!user) return Response.json({ users: [] });

  const existing = await prisma.conversation.findFirst({
    where: {
      AND: [
        { members: { some: { userId: session.user.id } } },
        { members: { some: { userId: user.id } } },
        { members: { every: { userId: { in: [session.user.id, user.id] } } } },
      ],
    },
    select: { id: true, status: true, requestedById: true },
  });

  return Response.json({
    users: [
      {
        ...user,
        conversationId: existing?.id ?? null,
        status: existing?.status ?? null,
        requestedById: existing?.requestedById ?? null,
      },
    ],
  });
}
