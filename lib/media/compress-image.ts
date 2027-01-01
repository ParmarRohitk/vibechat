export const MAX_IMAGE_BYTES = 1.5 * 1024 * 1024; // 1.5 MB
export const MAX_LONGEST_EDGE = 2048;
export const FALLBACK_LONGEST_EDGE = 1600;
export const MIN_QUALITY = 0.78;
export const QUALITY_STEP = 0.02;

export type ImageDimensions = { width: number; height: number };

/** Calculate downscaled dimensions so the longest edge is at most maxEdge without upscaling. */
export function fitWithinEdge(width: number, height: number, maxEdge: number): ImageDimensions {
  const longest = Math.max(width, height);
  if (longest <= maxEdge || longest <= 0) {
    return { width: Math.round(width), height: Math.round(height) };
  }
  const scale = maxEdge / longest;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

/** Check whether a canvas implementation supports WebP encoding. */
function encodeBlob(canvas: HTMLCanvasElement, mimeType: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mimeType, quality);
  });
}

async function loadImageElement(file: Blob): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(file);
  try {
    return await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("Could not decode image."));
      img.src = url;
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

function drawResized(source: CanvasImageSource, dims: ImageDimensions): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = dims.width;
  canvas.height = dims.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D context is unavailable.");
  ctx.drawImage(source, 0, 0, dims.width, dims.height);
  return canvas;
}

/**
 * Compresses an image file through HTMLCanvas (which strips EXIF/GPS metadata).
 * - Leaves files under 1.5 MB and within 2048px unchanged (unless forceStripExif is true).
 * - Downscales longest edge to max 2048px (never upscales).
 * - Encodes WebP at 0.85, falling back to JPEG at 0.88 if WebP is unsupported.
 * - Steps quality down by 0.02 (floor 0.78) if over 1.5 MB, then falls back to 1600px once.
 */
export async function compressImage(
  file: File,
  options?: { forceStripExif?: boolean },
): Promise<File> {
  if (!file.type.startsWith("image/") || file.type === "image/gif") {
    return file;
  }

  const img = await loadImageElement(file);
  const { naturalWidth, naturalHeight } = img;
  const longest = Math.max(naturalWidth, naturalHeight);

  // If already under 1.5 MB and within 2048px, upload unchanged unless EXIF stripping was requested.
  if (!options?.forceStripExif && file.size <= MAX_IMAGE_BYTES && longest <= MAX_LONGEST_EDGE) {
    return file;
  }

  const initialDims = fitWithinEdge(naturalWidth, naturalHeight, MAX_LONGEST_EDGE);
  let canvas = drawResized(img, initialDims);

  let targetMime = "image/webp";
  let quality = 0.85;
  let blob = await encodeBlob(canvas, targetMime, quality);

  if (!blob || blob.type !== "image/webp") {
    targetMime = "image/jpeg";
    quality = 0.88;
    blob = await encodeBlob(canvas, targetMime, quality);
  }

  while (blob && blob.size > MAX_IMAGE_BYTES && quality - QUALITY_STEP >= MIN_QUALITY - 1e-6) {
    quality = Number((quality - QUALITY_STEP).toFixed(2));
    blob = await encodeBlob(canvas, targetMime, quality);
  }

  if (blob && blob.size > MAX_IMAGE_BYTES && Math.max(canvas.width, canvas.height) > FALLBACK_LONGEST_EDGE) {
    const smallerDims = fitWithinEdge(naturalWidth, naturalHeight, FALLBACK_LONGEST_EDGE);
    canvas = drawResized(img, smallerDims);
    blob = await encodeBlob(canvas, targetMime, Math.max(MIN_QUALITY, quality));
  }

  if (!blob) {
    return file;
  }

  const ext = targetMime === "image/webp" ? "webp" : "jpg";
  const baseName = file.name.replace(/\.[^.]+$/, "") || "photo";
  return new File([blob], `${baseName}.${ext}`, { type: targetMime });
}
