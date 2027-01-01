import { DeleteObjectCommand } from "@aws-sdk/client-s3";
import { getStorage } from "@/lib/storage";

export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024; // 25 MB
export const MULTIPART_THRESHOLD_BYTES = 8 * 1024 * 1024; // 8 MB
export const MULTIPART_PART_SIZE = 8 * 1024 * 1024; // 8 MB

export const ALLOWED_MEDIA_MIME_TYPES = new Set([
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

export function normalizeMimeType(raw: string): string {
  return raw.split(";")[0]?.trim().toLowerCase() ?? "";
}

export function inferMediaKind(contentType: string): "PHOTO" | "VIDEO" | "AUDIO" | null {
  const mime = normalizeMimeType(contentType);
  if (mime.startsWith("image/")) return "PHOTO";
  if (mime.startsWith("video/")) return "VIDEO";
  if (mime.startsWith("audio/")) return "AUDIO";
  return null;
}

/** Delete an S3 object with exponential backoff retry (best-effort after DB commit). */
export async function deleteS3ObjectWithRetry(s3Key: string, maxAttempts = 3): Promise<boolean> {
  if (!s3Key) return false;
  let lastError: unknown = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const { client, bucket } = getStorage();
      await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: s3Key }));
      return true;
    } catch (error) {
      lastError = error;
      if (attempt < maxAttempts) {
        await new Promise((resolve) => setTimeout(resolve, 250 * attempt * attempt));
      }
    }
  }
  console.error("Failed to delete S3 object after retries", { s3Key, error: lastError });
  return false;
}
