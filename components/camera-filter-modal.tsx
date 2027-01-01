"use client";

import { Camera, LoaderCircle, RotateCcw, Save, Send, Square, Video, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { compressImage } from "@/lib/media/compress-image";
import { buildVideoRecorderOptions, MAX_RECORDING_SECONDS } from "@/lib/media/record-video";

type FilterName = "normal" | "beauty" | "glow";
export type ViewLimitOption = null | 1 | 2 | 3;

type Props = {
  busy?: boolean;
  canSendToChat: boolean;
  onCancel: () => void;
  onSaveToMedia: (file: File, viewLimit: ViewLimitOption) => Promise<void>;
  onSendToChat: (file: File, viewLimit: ViewLimitOption) => Promise<void>;
};

const FILTERS: { id: FilterName; label: string }[] = [
  { id: "normal", label: "Normal" },
  { id: "beauty", label: "Beauty" },
  { id: "glow", label: "Glow" },
];

function drawFilteredFrame(
  ctx: CanvasRenderingContext2D,
  video: HTMLVideoElement,
  width: number,
  height: number,
  filter: FilterName,
) {
  ctx.save();
  ctx.globalCompositeOperation = "source-over";
  ctx.globalAlpha = 1;
  ctx.filter = "none";

  // Keep unmirrored so sender preview and receiver view match identically
  if (filter === "normal") {
    ctx.drawImage(video, 0, 0, width, height);
  } else if (filter === "beauty") {
    // Original + soft blurred lift + slight brightness
    ctx.filter = "brightness(1.06)";
    ctx.drawImage(video, 0, 0, width, height);
    ctx.globalAlpha = 0.36;
    ctx.filter = "blur(4px) brightness(1.08)";
    ctx.drawImage(video, 0, 0, width, height);
  } else {
    // Glow: base frame + blurred copy blended with screen for highlight bloom
    ctx.drawImage(video, 0, 0, width, height);
    ctx.globalCompositeOperation = "screen";
    ctx.globalAlpha = 0.38;
    ctx.filter = "blur(10px) brightness(1.12)";
    ctx.drawImage(video, 0, 0, width, height);
  }
  ctx.restore();
}

export function CameraFilterModal({
  busy = false,
  canSendToChat,
  onCancel,
  onSaveToMedia,
  onSendToChat,
}: Props) {
  const [filter, setFilter] = useState<FilterName>("normal");
  const [captureMode, setCaptureMode] = useState<"photo" | "video">("photo");
  const [viewLimit, setViewLimit] = useState<ViewLimitOption>(null);
  const [recording, setRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState("");
  const [ready, setReady] = useState(false);
  const [capturedFile, setCapturedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState("");
  const [actionBusy, setActionBusy] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const thumbRefs = useRef<Record<FilterName, HTMLCanvasElement | null>>({
    normal: null,
    beauty: null,
    glow: null,
  });
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const rafRef = useRef<number | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const filterRef = useRef<FilterName>("normal");
  const previewUrlRef = useRef("");

  useEffect(() => {
    filterRef.current = filter;
  }, [filter]);

  const stopCamera = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) track.stop();
      streamRef.current = null;
    }
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function init() {
      if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
        setError("Camera requires HTTPS or localhost.");
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            width: { ideal: 720 },
            height: { ideal: 1280 },
            facingMode: "user",
          },
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        await video.play();
        setReady(true);

        let frameCount = 0;
        const render = () => {
          const canvas = canvasRef.current;
          if (!canvas || !video.videoWidth || !video.videoHeight) {
            rafRef.current = requestAnimationFrame(render);
            return;
          }
          if (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight) {
            canvas.width = video.videoWidth;
            canvas.height = video.videoHeight;
          }
          const ctx = canvas.getContext("2d");
          if (ctx) {
            drawFilteredFrame(ctx, video, canvas.width, canvas.height, filterRef.current);
          }

          // Update filter thumbnails every 4th frame to stay lightweight
          if (frameCount % 4 === 0) {
            for (const f of FILTERS) {
              const tCanvas = thumbRefs.current[f.id];
              if (!tCanvas) continue;
              const tCtx = tCanvas.getContext("2d");
              if (tCtx) {
                drawFilteredFrame(tCtx, video, tCanvas.width, tCanvas.height, f.id);
              }
            }
          }
          frameCount++;
          rafRef.current = requestAnimationFrame(render);
        };
        rafRef.current = requestAnimationFrame(render);
      } catch {
        setError("Camera or microphone permission was denied.");
      }
    }

    void init();
    return () => {
      cancelled = true;
      if (recorderRef.current?.state === "recording") {
        recorderRef.current.onstop = null;
        recorderRef.current.stop();
      }
      stopCamera();
      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
    };
  }, [stopCamera]);

  function resetCapture() {
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = "";
    }
    setPreviewUrl("");
    setCapturedFile(null);
    setElapsed(0);
    setError("");
  }

  async function takePhoto() {
    const canvas = canvasRef.current;
    if (!canvas || !ready) return;
    canvas.toBlob(
      async (blob) => {
        if (!blob) {
          setError("Could not capture photo.");
          return;
        }
        const rawFile = new File([blob], `photo-${Date.now()}.webp`, { type: blob.type || "image/webp" });
        const compressed = await compressImage(rawFile, { forceStripExif: true }).catch(() => rawFile);
        const url = URL.createObjectURL(compressed);
        previewUrlRef.current = url;
        setPreviewUrl(url);
        setCapturedFile(compressed);
      },
      "image/webp",
      0.85,
    );
  }

  function startVideo() {
    const canvas = canvasRef.current;
    const rawStream = streamRef.current;
    if (!canvas || !rawStream || !ready) return;
    if (typeof MediaRecorder === "undefined") {
      setError("Video recording is not supported in this browser.");
      return;
    }

    const canvasStream = canvas.captureStream(30);
    const audioTrack = rawStream.getAudioTracks()[0];
    if (audioTrack) canvasStream.addTrack(audioTrack);

    const { options, codec } = buildVideoRecorderOptions(canvas.width, canvas.height);
    const recorder = new MediaRecorder(canvasStream, options);
    chunksRef.current = [];
    recorder.ondataavailable = (event) => {
      if (event.data?.size > 0) chunksRef.current.push(event.data);
    };
    recorder.onstop = () => {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
      setRecording(false);
      const blob = new Blob(chunksRef.current, { type: codec.baseType });
      chunksRef.current = [];
      if (blob.size === 0) {
        setError("Empty video recording.");
        return;
      }
      const file = new File([blob], `video-${Date.now()}.${codec.ext}`, { type: codec.baseType });
      const url = URL.createObjectURL(blob);
      previewUrlRef.current = url;
      setPreviewUrl(url);
      setCapturedFile(file);
    };

    recorderRef.current = recorder;
    recorder.start(250);
    setRecording(true);
    setElapsed(0);
    timerRef.current = setInterval(() => {
      setElapsed((sec) => {
        const next = sec + 1;
        if (next >= MAX_RECORDING_SECONDS && recorderRef.current?.state === "recording") {
          recorderRef.current.stop();
        }
        return next;
      });
    }, 1000);
  }

  function stopVideo() {
    if (recorderRef.current?.state === "recording") {
      recorderRef.current.stop();
    }
  }

  async function runAction(kind: "save" | "send") {
    if (!capturedFile || actionBusy || busy) return;
    setActionBusy(true);
    setError("");
    try {
      if (kind === "save") await onSaveToMedia(capturedFile, viewLimit);
      else await onSendToChat(capturedFile, viewLimit);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Upload failed.");
    } finally {
      setActionBusy(false);
    }
  }

  const isDisabled = actionBusy || busy;

  return (
    <div className="camera-filter-panel">
      {error ? <div className="inline-error">{error}</div> : null}

      <div className="camera-stage">
        <video ref={videoRef} muted playsInline autoPlay style={{ display: "none" }} />
        <canvas
          ref={canvasRef}
          className="camera-canvas"
          style={{ display: capturedFile ? "none" : "block" }}
        />
        {capturedFile && previewUrl ? (
          captureMode === "photo" ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={previewUrl} alt="Captured preview" className="camera-preview-media" />
          ) : (
            <video src={previewUrl} controls playsInline className="camera-preview-media" />
          )
        ) : null}
        {recording ? (
          <span className="recorder-live-pill">
            <i /> REC {String(Math.floor(elapsed / 60)).padStart(2, "0")}:{String(elapsed % 60).padStart(2, "0")}
          </span>
        ) : null}
      </div>

      {!capturedFile ? (
        <>
          <div className="filter-thumbs" role="radiogroup" aria-label="Camera filter">
            {FILTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                role="radio"
                aria-checked={filter === f.id}
                className={`filter-thumb${filter === f.id ? " is-active" : ""}`}
                onClick={() => setFilter(f.id)}
              >
                <canvas
                  width={48}
                  height={64}
                  ref={(el) => {
                    thumbRefs.current[f.id] = el;
                  }}
                />
                <span>{f.label}</span>
              </button>
            ))}
          </div>

          <div className="camera-mode-row">
            <button
              type="button"
              className={`analytics-tab${captureMode === "photo" ? " analytics-tab-active" : ""}`}
              disabled={recording}
              onClick={() => setCaptureMode("photo")}
            >
              Photo
            </button>
            <button
              type="button"
              className={`analytics-tab${captureMode === "video" ? " analytics-tab-active" : ""}`}
              disabled={recording}
              onClick={() => setCaptureMode("video")}
            >
              Video
            </button>
          </div>
        </>
      ) : (
        <div className="view-limit-picker">
          <span>View limit:</span>
          {([null, 1, 2, 3] as ViewLimitOption[]).map((opt) => (
            <button
              key={String(opt)}
              type="button"
              className={`timer-preset${viewLimit === opt ? " timer-preset-active" : ""}`}
              onClick={() => setViewLimit(opt)}
            >
              {opt === null ? "Unlimited" : String(opt)}
            </button>
          ))}
        </div>
      )}

      <div className="recorder-actions">
        {!capturedFile ? (
          captureMode === "photo" ? (
            <button type="button" className="recorder-btn recorder-btn-primary" disabled={!ready} onClick={() => void takePhoto()}>
              <Camera size={16} /> Capture photo
            </button>
          ) : recording ? (
            <button type="button" className="recorder-btn recorder-btn-stop" onClick={stopVideo}>
              <Square size={15} fill="currentColor" /> Stop
            </button>
          ) : (
            <button type="button" className="recorder-btn recorder-btn-primary" disabled={!ready} onClick={startVideo}>
              <Video size={16} /> Record video
            </button>
          )
        ) : (
          <>
            <button type="button" className="recorder-btn recorder-btn-secondary" disabled={isDisabled} onClick={resetCapture}>
              <RotateCcw size={15} /> Retake
            </button>
            <button type="button" className="recorder-btn recorder-btn-secondary" disabled={isDisabled} onClick={() => void runAction("save")}>
              {isDisabled ? <LoaderCircle size={15} className="spin" /> : <Save size={15} />} Save to Media
            </button>
            {canSendToChat ? (
              <button type="button" className="recorder-btn recorder-btn-primary" disabled={isDisabled} onClick={() => void runAction("send")}>
                {isDisabled ? <LoaderCircle size={15} className="spin" /> : <Send size={15} />} Send to chat
              </button>
            ) : null}
          </>
        )}
        <button type="button" className="recorder-btn recorder-btn-secondary" disabled={isDisabled} onClick={onCancel}>
          <X size={15} /> Cancel
        </button>
      </div>
    </div>
  );
}
