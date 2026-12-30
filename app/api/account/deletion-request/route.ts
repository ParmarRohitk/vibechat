import { z } from "zod";
import { auth } from "@/lib/auth";
import { DELETION_REASONS, getActiveDeletionRequest } from "@/lib/account-status";
import { errorResponse } from "@/lib/http";
import { prisma } from "@/lib/prisma";
import { checkRateLimit } from "@/lib/rate-limit";

const createSchema = z.object({
  reason: z.enum(DELETION_REASONS),
  message: z.string().trim().min(3, "Write a short message explaining your request.").max(1000),
});

export async function GET() {
  const session = await auth();
  if (!session?.user?.id) return errorResponse("Sign in required.", 401);

  const request = await getActiveDeletionRequest(session.user.id);
  return Response.json({ request });
}

export async function POST(request: Request) {
  const session = await auth();
  if (!session?.user?.id) return errorResponse("Sign in required.", 401);

  if (!(await checkRateLimit(`deletion-req:${session.user.id}`, 5, 60 * 60 * 1000))) {
    return errorResponse("Too many requests. Please try again later.", 429);
  }

  const parsed = createSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return errorResponse(parsed.error.issues[0]?.message ?? "Invalid deletion request.");
  }

  const existing = await prisma.accountDeletionRequest.findFirst({
    where: { userId: session.user.id, status: "PENDING" },
    select: { id: true },
  });
  if (existing) {
    return errorResponse("You already have a pending account deletion request.", 409);
  }

  const created = await prisma.accountDeletionRequest.create({
    data: {
      userId: session.user.id,
      reason: parsed.data.reason,
      status: "PENDING",
      messages: {
        create: {
          senderRole: "USER",
          body: parsed.data.message,
        },
      },
    },
    select: {
      id: true,
      reason: true,
      status: true,
      createdAt: true,
      updatedAt: true,
      messages: {
        orderBy: { createdAt: "asc" },
        select: {
          id: true,
          senderRole: true,
          body: true,
          createdAt: true,
        },
      },
    },
  });

  return Response.json({ request: created }, { status: 201 });
}
