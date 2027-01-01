import { randomUUID } from "node:crypto";
import { CreateMultipartUploadCommand } from "@aws-sdk/client-s3";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { errorResponse } from "@/lib/http";
import {
  ALLOWED_MEDIA_MIME_TYPES,
  MAX_UPLOAD_BYTES,
  MULTIPART_PART_SIZE,
  normalizeMimeType,
} from "@/lib/media/constants";
import { prisma } from "@/lib/prisma";
import { checkRateLimit } from "@/lib/rate-limit";
import { getStorage } from "@/lib/storage";

const startSchema = z.object({
  fileName: z.string().trim().min(1).max(180),
  contentType: z.string().min(1).max(120),
  size: z.number().int().positive().max(MAX_UPLOAD_BYTES),
});

export async function POST(request: Request) {
  const session = await auth();
  if (!session?.user?.id) return errorResponse("Sign in required.", 401);
  if (!(await checkRateLimit(`upload:${session.user.id}`, 40, 60 * 60 * 1000))) {
    return errorResponse("You've uploaded too many files. Try again later.", 429);
  }

  const parsed = startSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return errorResponse("The file details are invalid.", 400);

  const contentType = normalizeMimeType(parsed.data.contentType);
  if (!ALLOWED_MEDIA_MIME_TYPES.has(contentType)) {
    return errorResponse("This file type is not supported.", 400);
  }

  try {
    const { client, bucket } = getStorage();
    const extension =
      parsed.data.fileName.split(".").pop()?.toLowerCase().replace(/[^a-z0-9]/g, "") ?? "";
    const s3Key = `users/${session.user.id}/${randomUUID()}${extension ? `.${extension}` : ""}`;
    const created = await client.send(
      new CreateMultipartUploadCommand({
        Bucket: bucket,
        Key: s3Key,
        ContentType: contentType,
      }),
    );
    if (!created.UploadId) {
      return errorResponse("Could not start multipart upload.", 503);
    }

    const totalParts = Math.ceil(parsed.data.size / MULTIPART_PART_SIZE);
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);

    const record = await prisma.uploadSession.create({
      data: {
        ownerId: session.user.id,
        s3Key,
        s3UploadId: created.UploadId,
        fileName: parsed.data.fileName,
        contentType,
        totalSize: parsed.data.size,
        partSize: MULTIPART_PART_SIZE,
        totalParts,
        completedParts: [],
        status: "IN_PROGRESS",
        expiresAt,
      },
      select: {
        id: true,
        s3Key: true,
        partSize: true,
        totalParts: true,
        completedParts: true,
        expiresAt: true,
      },
    });

    return Response.json({
      id: record.id,
      key: record.s3Key,
      partSize: record.partSize,
      totalParts: record.totalParts,
      completedParts: record.completedParts,
      expiresAt: record.expiresAt,
    }, { status: 201 });
  } catch (error) {
    console.error("Could not start multipart upload", error);
    return errorResponse("File uploads are currently unavailable.", 503);
  }
}
