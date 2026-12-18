import { z } from "zod";
import {
  generateOtpCode,
  getAdminOtpIdentifier,
  hashOtp,
  isAdminEmail,
} from "@/lib/admin";
import { sendAccountEmail } from "@/lib/email";
import { errorResponse, getClientAddress } from "@/lib/http";
import { prisma } from "@/lib/prisma";
import { checkRateLimit } from "@/lib/rate-limit";

const schema = z.object({
  email: z.string().trim().email().max(254),
});

export async function POST(request: Request) {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return errorResponse("Enter a valid email address.");
  }

  const email = parsed.data.email.toLowerCase();
  if (!isAdminEmail(email)) {
    return errorResponse("This email is not authorized for admin login.", 403);
  }

  if (!(await checkRateLimit(`admin-otp-send:${getClientAddress(request)}`, 5, 15 * 60 * 1000))) {
    return errorResponse("Too many OTP requests. Try again in a few minutes.", 429);
  }

  const otp = generateOtpCode();
  const tokenHash = hashOtp(email, otp);
  const identifier = getAdminOtpIdentifier(email);
  const expires = new Date(Date.now() + 10 * 60 * 1000);

  await prisma.verificationToken.deleteMany({ where: { identifier } });
  await prisma.verificationToken.create({
    data: { identifier, token: tokenHash, expires },
  });

  try {
    await sendAccountEmail(
      email,
      "Your VibeChat Admin OTP",
      `<div style="font-family:Arial,sans-serif;line-height:1.6;color:#1b2028">
        <h2 style="margin:0 0 12px">VibeChat Admin Sign-In</h2>
        <p style="margin:0 0 12px">Use this one-time verification code to sign in to the admin console:</p>
        <p style="font-size:28px;font-weight:700;letter-spacing:6px;margin:16px 0;color:#4e60c5">${otp}</p>
        <p style="margin:0;color:#646a75;font-size:13px">This code expires in 10 minutes. If you did not request it, ignore this email.</p>
      </div>`,
    );
  } catch (error) {
    await prisma.verificationToken.deleteMany({ where: { identifier } });
    console.error("Admin OTP email delivery failed", error);
    return errorResponse(
      "Could not send OTP email. Verify your sender domain in Resend and try again.",
      503,
    );
  }

  return Response.json({
    message: "A 6-digit OTP has been sent to the admin email.",
    expiresInSeconds: 600,
  });
}
