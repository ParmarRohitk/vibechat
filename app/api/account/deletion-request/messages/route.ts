import { z } from "zod";
import { auth } from "@/lib/auth";
import { errorResponse } from "@/lib/http";
import { prisma } from "@/lib/prisma";
import { checkRateLimit } from "@/lib/rate-limit";

const messageSchema = z.object({
  body: z.string().trim().min(1, "Enter a message.").max(1000),
});

export async function POST(request: Request) {
  const session = await auth();
  if (!session?.user?.id) return errorResponse("Sign in required.", 401);

  if (!(await checkRateLimit(`deletion-msg:${session.user.id}`, 20, 15 * 60 * 1000))) {
    return errorResponse("Too many messages. Please wait a moment.", 429);
  }

  const parsed = messageSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return errorResponse(parsed.error.issues[0]?.message ?? "Invalid message.");
  }

  const active = await prisma.accountDeletionRequest.findFirst({
    where: { userId: session.user.id, status: "PENDING" },
    select: { id: true },
  });
  if (!active) {
    return errorResponse("No pending account deletion request found.", 404);
  }

  const [created] = await Promise.all([
    prisma.deletionRequestMessage.create({
      data: {
        requestId: active.id,
        senderRole: "USER",
        body: parsed.data.body,
      },
      select: { id: true, senderRole: true, body: true, createdAt: true },
    }),
    prisma.accountDeletionRequest.update({
      where: { id: active.id },
      data: { updatedAt: new Date() },
    }),
  ]);

  return Response.json({ message: created }, { status: 201 });
}
