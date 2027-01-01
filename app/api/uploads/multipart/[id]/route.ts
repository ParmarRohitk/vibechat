import { AbortMultipartUploadCommand, ListPartsCommand } from "@aws-sdk/client-s3";
import { auth } from "@/lib/auth";
import { errorResponse } from "@/lib/http";
import { prisma } from "@/lib/prisma";
import { getStorage } from "@/lib/storage";

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: RouteContext) {
  const session = await auth();
  if (!session?.user?.id) return errorResponse("Sign in required.", 401);
  const { id } = await params;

  const upload = await prisma.uploadSession.findUnique({
    where: { id },
    select: {
      id: true,
      ownerId: true,
      s3Key: true,
      s3UploadId: true,
      partSize: true,
      totalParts: true,
      completedParts: true,
      status: true,
      expiresAt: true,
    },
  });
  if (!upload || upload.ownerId !== session.user.id) {
    return errorResponse("Upload session not found.", 404);
  }

  let completedParts: { partNumber: number; eTag: string }[] = Array.isArray(upload.completedParts)
    ? (upload.completedParts as { partNumber: number; eTag: string }[])
    : [];

  if (upload.status === "IN_PROGRESS") {
    try {
      const { client, bucket } = getStorage();
      const listed = await client.send(
        new ListPartsCommand({
          Bucket: bucket,
          Key: upload.s3Key,
          UploadId: upload.s3UploadId,
        }),
      );
      completedParts = (listed.Parts ?? [])
        .filter((p) => p.PartNumber && p.ETag)
        .map((p) => ({ partNumber: p.PartNumber!, eTag: p.ETag! }));
      await prisma.uploadSession.update({
        where: { id: upload.id },
        data: { completedParts },
      });
    } catch {
      // Fallback to DB snapshot if S3 list fails
    }
  }

  return Response.json({
    id: upload.id,
    partSize: upload.partSize,
    totalParts: upload.totalParts,
    completedParts,
    status: upload.status,
    expiresAt: upload.expiresAt,
  });
}

export async function DELETE(_request: Request, { params }: RouteContext) {
  const session = await auth();
  if (!session?.user?.id) return errorResponse("Sign in required.", 401);
  const { id } = await params;

  const upload = await prisma.uploadSession.findUnique({
    where: { id },
    select: { id: true, ownerId: true, s3Key: true, s3UploadId: true, status: true },
  });
  if (!upload || upload.ownerId !== session.user.id) {
    return errorResponse("Upload session not found.", 404);
  }

  if (upload.status === "IN_PROGRESS") {
    try {
      const { client, bucket } = getStorage();
      await client.send(
        new AbortMultipartUploadCommand({
          Bucket: bucket,
          Key: upload.s3Key,
          UploadId: upload.s3UploadId,
        }),
      );
    } catch (error) {
      console.error("Failed to abort multipart upload in S3", error);
    }
    await prisma.uploadSession.update({
      where: { id: upload.id },
      data: { status: "ABORTED" },
    });
  }

  return Response.json({ aborted: true });
}
