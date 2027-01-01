import { MULTIPART_THRESHOLD_BYTES, normalizeMimeType } from "./constants";

export type UploadedFileResult = {
  key: string;
  fileName: string;
  contentType: string;
  size: number;
};

type CompletedPart = {
  partNumber: number;
  eTag: string;
};

async function jsonRequest<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: { "Content-Type": "application/json", ...init?.headers },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? "Upload failed.");
  return data as T;
}

/**
 * Uploads a file using single presigned PUT (< 8 MB) or S3 multipart upload (>= 8 MB).
 * Supports resuming missing parts in memory only (nothing persisted to browser storage).
 */
export async function uploadFileSmart(
  file: File,
  onProgress?: (pct: number) => void,
): Promise<UploadedFileResult> {
  const contentType = normalizeMimeType(file.type) || "application/octet-stream";

  if (file.size < MULTIPART_THRESHOLD_BYTES) {
    const signed = await jsonRequest<{
      uploadUrl: string;
      key: string;
      fileName: string;
      contentType: string;
      size: number;
    }>("/api/uploads/sign", {
      method: "POST",
      body: JSON.stringify({ fileName: file.name, contentType, size: file.size }),
    });
    const put = await fetch(signed.uploadUrl, {
      method: "PUT",
      headers: { "Content-Type": signed.contentType },
      body: file,
    });
    if (!put.ok) throw new Error(`Could not upload ${file.name}.`);
    onProgress?.(100);
    return {
      key: signed.key,
      fileName: signed.fileName,
      contentType: signed.contentType,
      size: signed.size,
    };
  }

  // Start multipart upload session (server determines partSize & totalParts).
  const started = await jsonRequest<{
    id: string;
    key: string;
    partSize: number;
    totalParts: number;
    completedParts: CompletedPart[];
  }>("/api/uploads/multipart", {
    method: "POST",
    body: JSON.stringify({ fileName: file.name, contentType, size: file.size }),
  });

  const completedMap = new Map<number, string>(
    started.completedParts.map((part) => [part.partNumber, part.eTag]),
  );

  try {
    const missingPartNumbers: number[] = [];
    for (let p = 1; p <= started.totalParts; p++) {
      if (!completedMap.has(p)) missingPartNumbers.push(p);
    }

    if (missingPartNumbers.length > 0) {
      const signedParts = await jsonRequest<{
        parts: { partNumber: number; uploadUrl: string }[];
      }>(`/api/uploads/multipart/${started.id}/parts`, {
        method: "POST",
        body: JSON.stringify({ partNumbers: missingPartNumbers }),
      });

      for (const { partNumber, uploadUrl } of signedParts.parts) {
        const start = (partNumber - 1) * started.partSize;
        const end = Math.min(file.size, start + started.partSize);
        const chunk = file.slice(start, end);

        const putRes = await fetch(uploadUrl, {
          method: "PUT",
          body: chunk,
        });
        if (!putRes.ok) {
          throw new Error(`Part ${partNumber} upload failed.`);
        }
        const eTag = putRes.headers.get("etag") ?? putRes.headers.get("ETag") ?? "";
        if (!eTag) {
          throw new Error(`Missing ETag for part ${partNumber}.`);
        }
        completedMap.set(partNumber, eTag);
        onProgress?.(Math.round((completedMap.size / started.totalParts) * 95));
      }
    }

    const partsPayload = Array.from(completedMap.entries())
      .sort(([a], [b]) => a - b)
      .map(([partNumber, eTag]) => ({ partNumber, eTag }));

    const completed = await jsonRequest<{
      key: string;
      fileName: string;
      contentType: string;
      size: number;
    }>(`/api/uploads/multipart/${started.id}/complete`, {
      method: "POST",
      body: JSON.stringify({ parts: partsPayload }),
    });
    onProgress?.(100);
    return completed;
  } catch (error) {
    // Best-effort abort so incomplete parts don't linger
    await fetch(`/api/uploads/multipart/${started.id}`, { method: "DELETE" }).catch(() => undefined);
    throw error;
  }
}
