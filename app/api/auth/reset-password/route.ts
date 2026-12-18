import { createHash } from "node:crypto";
import { hash } from "bcryptjs";
import { NextResponse } from "next/server";
import { z } from "zod";
import { invalidateAuthVersionCache } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

const schema = z.object({
  token: z.string().min(20),
  password: z.string().min(10).max(128),
});

export async function POST(request: Request) {
  const input = schema.safeParse(await request.json().catch(() => null));
  if (!input.success) return NextResponse.json({ error: "Choose a password with at least 10 characters." }, { status: 400 });

  const tokenHash = createHash("sha256").update(input.data.token).digest("hex");
  const reset = await prisma.passwordResetToken.findUnique({ where: { tokenHash } });
  if (!reset || reset.expiresAt <= new Date()) {
    return NextResponse.json({ error: "This reset link has expired or was already used." }, { status: 400 });
  }

  await prisma.$transaction([
    prisma.user.update({
      where: { id: reset.userId },
      data: { passwordHash: await hash(input.data.password, 12), authVersion: { increment: 1 } },
    }),
    prisma.passwordResetToken.delete({ where: { id: reset.id } }),
    prisma.session.deleteMany({ where: { userId: reset.userId } }),
  ]);
  invalidateAuthVersionCache(reset.userId);
  return Response.json({ message: "Password updated. You can now sign in." });
}
