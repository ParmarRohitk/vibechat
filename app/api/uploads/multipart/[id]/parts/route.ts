import { UploadPartCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { errorResponse } from "@/lib/http";
import { prisma } from "@/lib/prisma";
import { getStorage } from "@/lib/storage";

const partsSchema = z.object({
  partNumbers: z.array(z.number().int().positive().max(100)).min(1).max(20),
});

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: RouteContext) {
  const session = await auth();
  if (!session?.user?.id) return errorResponse("Sign in required.", 401);
  const { id } = await params;

  const parsed = partsSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return errorResponse("Invalid part numbers.", 400);

  const upload = await prisma.uploadSession.findUnique({
    where: { id },
    select: {
      id: true,
      ownerId: true,
      s3Key: true,
      s3UploadId: true,
      totalParts: true,
      status: true,
      expiresAt: true,
    },
  });
  if (!upload || upload.ownerId !== session.user.id) {
    return errorResponse("Upload session not found.", 404);
  }
  if (upload.status !== "IN_PROGRESS" || upload.expiresAt <= new Date()) {
    return errorResponse("Upload session is no longer active.", 409);
  }

  const invalid = parsed.data.partNumbers.some((n) => n < 1 || n > upload.totalParts);
  if (invalid) return errorResponse("Part number out of range.", 400);

  const { client, bucket } = getStorage();
  const signed = await Promise.all(
    parsed.data.partNumbers.map(async (partNumber) => {
      const uploadUrl = await getSignedUrl(
        client,
        new UploadPartCommand({
          Bucket: bucket,
          Key: upload.s3Key,
          UploadId: upload.s3UploadId,
          PartNumber: partNumber,
        }),
        { expiresIn: 300 },
      );
      return { partNumber, uploadUrl };
    }),
  );

  return Response.json({ parts: signed });
}
