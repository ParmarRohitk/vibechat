import { auth } from "@/lib/auth";
import { errorResponse } from "@/lib/http";
import { prisma } from "@/lib/prisma";
import { z } from "zod";

const schema = z.object({
  name: z.string().trim().min(2).max(60),
  bio: z.string().trim().max(240).optional().default(""),
  image: z.string().url().max(2048).nullable().optional(),
});

export async function GET() {
  const session = await auth();
  if (!session?.user?.id) return errorResponse("Sign in required.", 401);
  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { id: true, name: true, bio: true, image: true, email: true },
  });
  if (!user) return errorResponse("User not found.", 404);
  return Response.json({ user });
}

export async function PATCH(request: Request) {
  const session = await auth();
  if (!session?.user?.id) return errorResponse("Sign in required.", 401);
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return errorResponse(parsed.error.issues[0]?.message ?? "Invalid profile details.");
  const user = await prisma.user.update({
    where: { id: session.user.id },
    data: parsed.data,
    select: { id: true, name: true, bio: true, image: true, email: true },
  });
  return Response.json({ user });
}
