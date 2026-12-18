import { createHash, randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getClientAddress } from "@/lib/http";
import { getAuthBaseUrl, sendAccountEmail } from "@/lib/email";
import { checkRateLimit } from "@/lib/rate-limit";

const schema = z.object({ email: z.string().email().max(254) });

export async function POST(request: Request) {
  const input = schema.safeParse(await request.json().catch(() => null));
  if (!input.success) return NextResponse.json({ error: "Enter a valid email address." }, { status: 400 });
  if (!(await checkRateLimit(`forgot:${getClientAddress(request)}`, 4, 60 * 60 * 1000))) {
    return NextResponse.json({ error: "Too many requests. Try again later." }, { status: 429 });
  }
  let baseUrl: URL;
  try {
    baseUrl = getAuthBaseUrl(request);
  } catch (error) {
    console.error("Password reset email URL is not configured", error);
    return NextResponse.json({ error: "Password reset is not configured yet." }, { status: 503 });
  }

  const email = input.data.email.toLowerCase();
  const user = await prisma.user.findUnique({ where: { email } });
  if (user?.passwordHash) {
    const token = randomBytes(32).toString("base64url");
    const tokenHash = createHash("sha256").update(token).digest("hex");
    await prisma.passwordResetToken.deleteMany({ where: { userId: user.id } });
    await prisma.passwordResetToken.create({
      data: { tokenHash, userId: user.id, expiresAt: new Date(Date.now() + 1000 * 60 * 30) },
    });
    const url = new URL("/reset-password", baseUrl);
    url.searchParams.set("token", token);
    try {
      await sendAccountEmail(
        email,
        "Reset your VibeChat password",
        `<p><a href="${url.toString()}">Choose a new password</a>. This link expires in 30 minutes.</p>`,
      );
    } catch (error) {
      await prisma.passwordResetToken.deleteMany({ where: { userId: user.id } });
      console.error("Password reset email delivery failed", error);
      return NextResponse.json({ error: "We couldn't send a reset email. Please try again later." }, { status: 503 });
    }
  }

  return Response.json({ message: "If an account exists for that email, a reset link is on its way." });
}
