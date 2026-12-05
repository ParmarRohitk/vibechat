import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { errorResponse } from "@/lib/http";

export async function GET(request: Request) {
  const session = await auth();
  if (!session?.user?.id) return errorResponse("Sign in required.", 401);
  const query = new URL(request.url).searchParams.get("q")?.trim();
  if (!query || query.length < 2) return Response.json({ users: [] });

  const users = await prisma.user.findMany({
    where: {
      id: { not: session.user.id },
      emailVerified: { not: null },
      OR: [
        { name: { contains: query.slice(0, 80), mode: "insensitive" } },
        { email: { contains: query.slice(0, 80), mode: "insensitive" } },
      ],
      NOT: {
        OR: [
          { blocks: { some: { blockedId: session.user.id } } },
          { blockedBy: { some: { blockerId: session.user.id } } },
        ],
      },
    },
    select: { id: true, name: true, email: true, image: true },
    take: 10,
    orderBy: { name: "asc" },
  });
  return Response.json({ users });
}
