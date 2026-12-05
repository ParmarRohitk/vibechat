import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";

const schema = z.object({ token: z.string().min(20), email: z.string().email() });

export async function POST(request: Request) {
  const input = schema.safeParse(await request.json().catch(() => null));
  if (!input.success) return NextResponse.json({ error: "This verification link is invalid." }, { status: 400 });

  const token = createHash("sha256").update(input.data.token).digest("hex");
  const record = await prisma.verificationToken.findUnique({
    where: { identifier_token: { identifier: input.data.email.toLowerCase(), token } },
  });
  if (!record || record.expires <= new Date()) {
    return NextResponse.json({ error: "This verification link has expired or was already used." }, { status: 400 });
  }

  await prisma.$transaction([
    prisma.user.update({
      where: { email: record.identifier },
      data: { emailVerified: new Date() },
    }),
    prisma.verificationToken.delete({
      where: { identifier_token: { identifier: record.identifier, token } },
    }),
  ]);
  return Response.json({ message: "Email verified. You can now sign in." });
}
