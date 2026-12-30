import { randomUUID } from "node:crypto";
import { PutObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { auth } from "@/lib/auth";
import { getStorage } from "@/lib/storage";
import { errorResponse } from "@/lib/http";
import { z } from "zod";
import { checkRateLimit } from "@/lib/rate-limit";

const MAX_FILE_SIZE = 25 * 1024 * 1024; // 25 MB for short voice/video messages

const schema = z.object({
  fileName: z.string().trim().min(1).max(180),
  contentType: z.string().min(1).max(120),
  size: z.number().int().positive().max(MAX_FILE_SIZE),
});

const allowedTypes = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "audio/webm",
  "audio/mp4",
  "audio/ogg",
  "audio/wav",
  "audio/mpeg",
  "audio/aac",
  "audio/x-m4a",
  "video/webm",
  "video/mp4",
  "video/quicktime",
  "application/pdf",
  "text/plain",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
]);

function normalizeContentType(raw: string) {
  return raw.split(";")[0]?.trim().toLowerCase() ?? "";
}

export async function POST(request: Request) {
  const session = await auth();
  if (!session?.user?.id) return errorResponse("Sign in required.", 401);
  if (!(await checkRateLimit(`upload:${session.user.id}`, 40, 60 * 60 * 1000))) {
    return errorResponse("You've uploaded too many files. Try again later.", 429);
  }

  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return errorResponse("The file details are invalid.");
  const contentType = normalizeContentType(parsed.data.contentType);
  if (!allowedTypes.has(contentType)) {
    return errorResponse("This file type is not supported.");
  }

  try {
    const { client, bucket } = getStorage();
    const extension =
      parsed.data.fileName.split(".").pop()?.toLowerCase().replace(/[^a-z0-9]/g, "") ?? "";
    const key = `users/${session.user.id}/${randomUUID()}${extension ? `.${extension}` : ""}`;
    const uploadUrl = await getSignedUrl(
      client,
      new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        ContentType: contentType,
        ContentLength: parsed.data.size,
      }),
      { expiresIn: 60 },
    );
    return Response.json({
      uploadUrl,
      key,
      fileName: parsed.data.fileName,
      contentType,
      size: parsed.data.size,
    });
  } catch (error) {
    console.error("Could not create file upload URL", error);
    return errorResponse("File uploads are currently unavailable.", 503);
  }
}
