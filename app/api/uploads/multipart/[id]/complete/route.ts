import { CompleteMultipartUploadCommand } from "@aws-sdk/client-s3";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { errorResponse } from "@/lib/http";
import { prisma } from "@/lib/prisma";
import { getStorage } from "@/lib/storage";

const completeSchema = z.object({
  parts: z
    .array(
      z.object({
        partNumber: z.number().int().positive(),
        eTag: z.string().trim().min(1).max(200),
      }),
    )
    .min(1)
    .max(100),
});

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: RouteContext) {
  const session = await auth();
  if (!session?.user?.id) return errorResponse("Sign in required.", 401);
  const { id } = await params;

  const parsed = completeSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return errorResponse("Invalid multipart completion payload.", 400);

  const upload = await prisma.uploadSession.findUnique({
    where: { id },
    select: {
      id: true,
      ownerId: true,
      s3Key: true,
      s3UploadId: true,
      fileName: true,
      contentType: true,
      totalSize: true,
      totalParts: true,
      status: true,
    },
  });
  if (!upload || upload.ownerId !== session.user.id) {
    return errorResponse("Upload session not found.", 404);
  }
  if (upload.status !== "IN_PROGRESS") {
    return errorResponse("Upload session is already closed.", 409);
  }

  const sortedParts = [...parsed.data.parts].sort((a, b) => a.partNumber - b.partNumber);
  if (sortedParts.length !== upload.totalParts) {
    return errorResponse("Missing uploaded parts.", 400);
  }

  try {
    const { client, bucket } = getStorage();
    await client.send(
      new CompleteMultipartUploadCommand({
        Bucket: bucket,
        Key: upload.s3Key,
        UploadId: upload.s3UploadId,
        MultipartUpload: {
          Parts: sortedParts.map((part) => ({
            PartNumber: part.partNumber,
            ETag: part.eTag,
          })),
        },
      }),
    );

    await prisma.uploadSession.update({
      where: { id: upload.id },
      data: {
        status: "COMPLETED",
        completedParts: sortedParts,
      },
    });

    return Response.json({
      key: upload.s3Key,
      fileName: upload.fileName,
      contentType: upload.contentType,
      size: upload.totalSize,
    });
  } catch (error) {
    console.error("Could not complete multipart upload", error);
    return errorResponse("Could not finalize upload.", 502);
  }
}
