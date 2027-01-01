import type { OverlaySpec } from "../filters/catalog";

/** Strictly self-hosted MediaPipe asset paths (no external CDN URLs). */
export const MEDIAPIPE_WASM_PATH = "/mediapipe/wasm";
export const MEDIAPIPE_MODEL_PATH = "/mediapipe/face_landmarker.task";
export const FACE_DETECT_MAX_EDGE = 480;
export const WATCHDOG_FRAME_TIME_MS = 50;
export const WATCHDOG_DURATION_MS = 3000;

export type NormalizedLandmark = { x: number; y: number; z?: number };

export type FaceDetectionResult = {
  landmarks: NormalizedLandmark[];
  transformMatrix?: number[];
};

export type OverlayPlacement = {
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
};

/**
 * Computes overlay draw coordinates, size, and head rotation from normalized face landmarks.
 * Returns null when no valid face is present (never freezes the previous overlay).
 */
export function computeOverlayPlacement(
  face: FaceDetectionResult | null,
  overlay: OverlaySpec,
  frameWidth: number,
  frameHeight: number,
): OverlayPlacement | null {
  if (!face || !face.landmarks || face.landmarks.length < 300) {
    return null;
  }
  const lm = face.landmarks;
  // Standard MediaPipe Face Mesh landmark indices
  const leftEyeOuter = lm[33];
  const rightEyeOuter = lm[263];
  const leftTemple = lm[234];
  const rightTemple = lm[454];
  const forehead = lm[10];

  if (!leftEyeOuter || !rightEyeOuter || !leftTemple || !rightTemple || !forehead) {
    return null;
  }

  const lx = leftEyeOuter.x * frameWidth;
  const ly = leftEyeOuter.y * frameHeight;
  const rx = rightEyeOuter.x * frameWidth;
  const ry = rightEyeOuter.y * frameHeight;

  const eyeMidX = (lx + rx) / 2;
  const eyeMidY = (ly + ry) / 2;
  const interOcular = Math.hypot(rx - lx, ry - ly);

  // Derive roll angle from matrix if provided, otherwise from eye outer corners.
  let rotation = Math.atan2(ry - ly, rx - lx);
  if (face.transformMatrix && face.transformMatrix.length >= 6) {
    const m0 = face.transformMatrix[0];
    const m1 = face.transformMatrix[1];
    if (Number.isFinite(m0) && Number.isFinite(m1)) {
      rotation = Math.atan2(m1, m0);
    }
  }

  const templeWidth = Math.hypot(
    (rightTemple.x - leftTemple.x) * frameWidth,
    (rightTemple.y - leftTemple.y) * frameHeight,
  );
  const aspect = overlay.heightPx / overlay.widthPx;

  let cx = eyeMidX;
  let cy = eyeMidY;
  let width = interOcular * overlay.scaleFactor;

  if (overlay.anchor === "eye-corners") {
    cx = eyeMidX;
    cy = eyeMidY + interOcular * overlay.offsetYRatio;
    width = interOcular * overlay.scaleFactor;
  } else if (overlay.anchor === "eye-midpoint") {
    cx = eyeMidX;
    cy = eyeMidY + interOcular * overlay.offsetYRatio;
    width = interOcular * overlay.scaleFactor;
  } else if (overlay.anchor === "temples") {
    cx = ((leftTemple.x + rightTemple.x) / 2) * frameWidth;
    cy = forehead.y * frameHeight + templeWidth * overlay.offsetYRatio * 0.4;
    width = templeWidth * overlay.scaleFactor;
  } else if (overlay.anchor === "forehead") {
    cx = forehead.x * frameWidth;
    cy = forehead.y * frameHeight + templeWidth * overlay.offsetYRatio * 0.35;
    width = templeWidth * overlay.scaleFactor;
  }

  const height = width * aspect;
  return { x: cx, y: cy, width, height, rotation };
}

/** Calculates downscaled detection canvas dimensions with longest edge capped at 480px. */
export function getDetectionSize(width: number, height: number): { width: number; height: number } {
  const longest = Math.max(width, height);
  if (longest <= FACE_DETECT_MAX_EDGE || longest <= 0) {
    return { width: Math.max(1, Math.round(width)), height: Math.max(1, Math.round(height)) };
  }
  const scale = FACE_DETECT_MAX_EDGE / longest;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

type FaceLandmarkerInstance = {
  detectForVideo: (input: HTMLCanvasElement | HTMLVideoElement, timestampMs: number) => {
    faceLandmarks?: NormalizedLandmark[][];
    facialTransformationMatrixes?: Array<{ data?: ArrayLike<number> }>;
  };
  close?: () => void;
};

/**
 * Self-hosted MediaPipe Face Landmarker wrapper.
 * Landmarks stay strictly in memory for the current frame and are never logged, stored, or uploaded.
 */
export class FaceTracker {
  private instance: FaceLandmarkerInstance | null = null;
  private detectCanvas: HTMLCanvasElement | null = null;
  private loadFailed = false;
  private disposed = false;

  get unavailable() {
    return this.loadFailed;
  }

  get ready() {
    return Boolean(this.instance && !this.disposed);
  }

  async init(): Promise<boolean> {
    if (this.disposed) return false;
    if (this.instance) return true;

    try {
      // Verify self-hosted model file exists before attempting WASM boot (prevents noisy errors).
      const head = await fetch(MEDIAPIPE_MODEL_PATH, { method: "HEAD" });
      if (!head.ok) {
        this.loadFailed = true;
        return false;
      }

      // Dynamic import via variable avoids build failure when optional package is not installed.
      const modName = "@mediapipe/tasks-vision";
      const vision = (await import(/* webpackIgnore: true */ modName)) as {
        FilesetResolver: { forVisionTasks: (path: string) => Promise<unknown> };
        FaceLandmarker: {
          createFromOptions: (
            fileset: unknown,
            opts: Record<string, unknown>,
          ) => Promise<FaceLandmarkerInstance>;
        };
      };

      const fileset = await vision.FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_PATH);
      const landmarker = await vision.FaceLandmarker.createFromOptions(fileset, {
        baseOptions: {
          modelAssetPath: MEDIAPIPE_MODEL_PATH,
        },
        runningMode: "VIDEO",
        numFaces: 1,
        outputFacialTransformationMatrixes: true,
      });

      if (this.disposed) {
        landmarker.close?.();
        return false;
      }
      this.instance = landmarker;
      if (typeof document !== "undefined") {
        this.detectCanvas = document.createElement("canvas");
      }
      return true;
    } catch {
      this.loadFailed = true;
      return false;
    }
  }

  detect(video: HTMLVideoElement, timestampMs: number): FaceDetectionResult | null {
    if (!this.instance || !this.detectCanvas || this.disposed) return null;
    if (!video.videoWidth || !video.videoHeight) return null;

    const { width, height } = getDetectionSize(video.videoWidth, video.videoHeight);
    if (this.detectCanvas.width !== width || this.detectCanvas.height !== height) {
      this.detectCanvas.width = width;
      this.detectCanvas.height = height;
    }
    const ctx = this.detectCanvas.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(video, 0, 0, width, height);

    const res = this.instance.detectForVideo(this.detectCanvas, timestampMs);
    const landmarks = res.faceLandmarks?.[0];
    if (!landmarks || landmarks.length === 0) return null;

    const matrixData = res.facialTransformationMatrixes?.[0]?.data;
    return {
      landmarks,
      transformMatrix: matrixData ? Array.from(matrixData) : undefined,
    };
  }

  dispose() {
    this.disposed = true;
    if (this.instance) {
      try {
        this.instance.close?.();
      } catch {
        // Ignore teardown errors
      }
      this.instance = null;
    }
    this.detectCanvas = null;
  }
}
