import { createHash, randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getAuthBaseUrl, sendAccountEmail } from "@/lib/email";
import { getClientAddress } from "@/lib/http";
import { prisma } from "@/lib/prisma";
import { checkRateLimit } from "@/lib/rate-limit";

const schema = z.object({ email: z.string().email().max(254) });

export async function POST(request: Request) {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Enter a valid email address." }, { status: 400 });
  if (!(await checkRateLimit(`verify:${getClientAddress(request)}`, 4, 60 * 60 * 1000))) {
    return NextResponse.json({ error: "Too many requests. Try again later." }, { status: 429 });
  }

  let baseUrl: URL;
  try {
    baseUrl = getAuthBaseUrl(request);
  } catch (error) {
    console.error("Verification email URL is not configured", error);
    return NextResponse.json({ error: "Email verification is not configured yet." }, { status: 503 });
  }

  const email = parsed.data.email.toLowerCase();
  const user = await prisma.user.findUnique({
    where: { email },
    select: { emailVerified: true, passwordHash: true },
  });
  if (user && !user.emailVerified && user.passwordHash) {
    const rawToken = randomBytes(32).toString("base64url");
    const token = createHash("sha256").update(rawToken).digest("hex");
    await prisma.verificationToken.deleteMany({ where: { identifier: email } });
    await prisma.verificationToken.create({
      data: { identifier: email, token, expires: new Date(Date.now() + 24 * 60 * 60 * 1000) },
    });
    const url = new URL("/verify-email", baseUrl);
    url.searchParams.set("token", rawToken);
    url.searchParams.set("email", email);
    try {
      await sendAccountEmail(
        email,
        "Verify your VibeChat email",
        `<p><a href="${url.toString()}">Verify your email address</a> to finish setting up your account.</p><p>This link expires in 24 hours.</p>`,
      );
    } catch (error) {
      await prisma.verificationToken.deleteMany({ where: { identifier: email } });
      console.error("Verification email delivery failed", error);
      return NextResponse.json({ error: "We couldn't send a verification email. Please try again later." }, { status: 503 });
    }
  }

  return Response.json({ message: "If your account needs verification, a link is on its way." });
}
