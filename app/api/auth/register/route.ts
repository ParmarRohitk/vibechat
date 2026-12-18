import { Prisma } from "@prisma/client";
import { hash } from "bcryptjs";
import { randomBytes, createHash } from "node:crypto";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getAuthBaseUrl, sendAccountEmail } from "@/lib/email";
import { errorResponse, getClientAddress } from "@/lib/http";
import { checkRateLimit } from "@/lib/rate-limit";
import { usernameSchema } from "@/lib/username";

const registrationSchema = z.object({
  name: z.string().trim().min(2).max(60),
  username: usernameSchema,
  email: z.string().trim().email().max(254),
  password: z.string().min(10).max(128),
});

export async function POST(request: Request) {
  let input: unknown;
  try {
    input = await request.json();
  } catch {
    return errorResponse("Invalid request body.");
  }

  const parsed = registrationSchema.safeParse(input);
  if (!parsed.success) {
    return errorResponse(parsed.error.issues[0]?.message ?? "Invalid registration details.");
  }
  try {
    getAuthBaseUrl(request);
  } catch (error) {
    console.error("Registration email URL is not configured", error);
    return errorResponse("Email verification is not configured yet.", 503);
  }
  if (!(await checkRateLimit(`register:${getClientAddress(request)}`, 5, 60 * 60 * 1000))) {
    return errorResponse("Too many account requests. Try again later.", 429);
  }

  const email = parsed.data.email.toLowerCase();
  const username = parsed.data.username;
  const [existingUser, existingUsername] = await Promise.all([
    prisma.user.findUnique({ where: { email }, select: { id: true } }),
    prisma.user.findUnique({ where: { username }, select: { id: true } }),
  ]);
  if (existingUser) return errorResponse("An account with this email already exists.", 409);
  if (existingUsername) return errorResponse("That username is already taken.", 409);

  const token = randomBytes(32).toString("base64url");
  const tokenHash = createHash("sha256").update(token).digest("hex");
  const expires = new Date(Date.now() + 1000 * 60 * 60 * 24);
  let userId: string;
  try {
    const user = await prisma.user.create({
      data: {
        name: parsed.data.name,
        username,
        email,
        passwordHash: await hash(parsed.data.password, 12),
      },
    });
    userId = user.id;
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const targets = Array.isArray(error.meta?.target) ? error.meta.target : [];
      if (targets.includes("username")) {
        return errorResponse("That username is already taken.", 409);
      }
      return errorResponse("An account with this email already exists.", 409);
    }
    throw error;
  }

  try {
    await prisma.verificationToken.create({
      data: { identifier: email, token: tokenHash, expires },
    });
    const url = new URL("/verify-email", getAuthBaseUrl(request));
    url.searchParams.set("token", token);
    url.searchParams.set("email", email);
    await sendAccountEmail(
      email,
      "Verify your VibeChat email",
      `<p>Welcome to VibeChat. <a href="${url.toString()}">Verify your email address</a> to finish setting up your account.</p><p>This link expires in 24 hours.</p>`,
    );
  } catch (error) {
    await prisma.verificationToken.deleteMany({ where: { identifier: email } });
    await prisma.user.delete({ where: { id: userId } });
    console.error("Registration email delivery failed", error);
    return errorResponse("We couldn't send the verification email. Please try again later.", 503);
  }

  return Response.json({ message: "Check your inbox for a verification link." }, { status: 201 });
}
