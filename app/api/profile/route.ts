import { Prisma } from "@prisma/client";
import { auth } from "@/lib/auth";
import { errorResponse } from "@/lib/http";
import { prisma } from "@/lib/prisma";
import { usernameSchema } from "@/lib/username";
import { z } from "zod";

const schema = z.object({
  name: z.string().trim().min(2).max(60),
  username: usernameSchema.optional(),
  bio: z.string().trim().max(240).optional().default(""),
  image: z
    .string()
    .url()
    .max(2048)
    .refine((value) => {
      try {
        return new URL(value).protocol === "https:";
      } catch {
        return false;
      }
    }, "Profile image URL must use https.")
    .nullable()
    .optional(),
});

export async function GET() {
  const session = await auth();
  if (!session?.user?.id) return errorResponse("Sign in required.", 401);
  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { id: true, name: true, username: true, bio: true, image: true, email: true },
  });
  if (!user) return errorResponse("User not found.", 404);
  return Response.json({ user });
}

export async function PATCH(request: Request) {
  const session = await auth();
  if (!session?.user?.id) return errorResponse("Sign in required.", 401);
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return errorResponse(parsed.error.issues[0]?.message ?? "Invalid profile details.");

  if (parsed.data.username) {
    const taken = await prisma.user.findFirst({
      where: { username: parsed.data.username, id: { not: session.user.id } },
      select: { id: true },
    });
    if (taken) return errorResponse("That username is already taken.", 409);
  }

  try {
    const user = await prisma.user.update({
      where: { id: session.user.id },
      data: parsed.data,
      select: { id: true, name: true, username: true, bio: true, image: true, email: true },
    });
    return Response.json({ user });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return errorResponse("That username is already taken.", 409);
    }
    throw error;
  }
}
