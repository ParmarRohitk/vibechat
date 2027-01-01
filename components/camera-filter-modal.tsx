"use client";

import { Camera, LoaderCircle, RotateCcw, Send, Square, Video, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { compressImage } from "@/lib/media/compress-image";
import { buildVideoRecorderOptions, MAX_RECORDING_SECONDS } from "@/lib/media/record-video";
import {
  getFilterById,
  MEN_FILTERS,
  NORMAL_FILTER,
  WOMEN_FILTERS,
  type FilterConfig,
} from "@/lib/camera/filters/catalog";
import { CameraFilterEngine } from "@/lib/camera/filters/engine";
import {
  FaceTracker,
  WATCHDOG_DURATION_MS,
  WATCHDOG_FRAME_TIME_MS,
  type FaceDetectionResult,
} from "@/lib/camera/face/tracker";

export type ViewLimitOption = null | 1 | 2 | 3;

type Props = {
  busy?: boolean;
  canSendToChat: boolean;
  onCancel: () => void;
  onSaveToMedia: (file: File, viewLimit: ViewLimitOption) => Promise<void>;
  onSendToChat: (file: File, viewLimit: ViewLimitOption) => Promise<void>;
};

export function CameraFilterModal({
  busy = false,
  canSendToChat,
  onCancel,
  onSaveToMedia,
  onSendToChat,
}: Props) {
  const [selectedId, setSelectedId] = useState<string>(NORMAL_FILTER.id);
  const [intensity, setIntensity] = useState<number>(NORMAL_FILTER.defaultIntensity);
  const [captureMode, setCaptureMode] = useState<"photo" | "video">("photo");
  const [viewLimit, setViewLimit] = useState<ViewLimitOption>(null);
  const [recording, setRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [ready, setReady] = useState(false);
  const [hasWebGL2, setHasWebGL2] = useState(true);
  const [faceModelFailed, setFaceModelFailed] = useState(false);
  const [faceDetected, setFaceDetected] = useState(false);
  const [capturedFile, setCapturedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState("");
  const [actionBusy, setActionBusy] = useState(false);

  const activeFilter: FilterConfig = getFilterById(selectedId);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const rafRef = useRef<number | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const previewUrlRef = useRef("");
  const engineRef = useRef<CameraFilterEngine | null>(null);
  const trackerRef = useRef<FaceTracker | null>(null);
  const filterRef = useRef<FilterConfig>(NORMAL_FILTER);
  const intensityRef = useRef<number>(NORMAL_FILTER.defaultIntensity);
  const faceDisabledRef = useRef(false);
  const slowStartRef = useRef<number | null>(null);
  const detectSkipRef = useRef(0);

  useEffect(() => {
    filterRef.current = activeFilter;
    intensityRef.current = intensity;
  }, [activeFilter, intensity]);

  const selectFilter = useCallback((filter: FilterConfig) => {
    setSelectedId(filter.id);
    setIntensity(filter.defaultIntensity);
    filterRef.current = filter;
    intensityRef.current = filter.defaultIntensity;
  }, []);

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
    engineRef.current?.dispose();
    engineRef.current = null;
    trackerRef.current?.dispose();
    trackerRef.current = null;
  }, []);

  useEffect(() => {
    let cancelled = false;
    const engine = new CameraFilterEngine();
    engineRef.current = engine;
    const tracker = new FaceTracker();
    trackerRef.current = tracker;
    let lastFace: FaceDetectionResult | null = null;

    async function init() {
      if (cancelled) return;
      setHasWebGL2(engine.usingWebGL2);

      if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
        setError("Camera requires HTTPS or localhost.");
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: 720 }, height: { ideal: 1280 }, facingMode: "user" },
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
        if (cancelled) return;
        setReady(true);

        // Initialize self-hosted MediaPipe model lazily without blocking Tier 1 preview.
        if (engine.usingWebGL2) {
          void tracker.init().then((ok) => {
            if (!cancelled && !ok) {
              setFaceModelFailed(true);
              faceDisabledRef.current = true;
            }
          });
        }

        const startTime = performance.now();
        const renderLoop = (now: number) => {
          if (cancelled) return;
          const frameStart = performance.now();
          const canvas = canvasRef.current;
          const currentFilter = filterRef.current;

          if (canvas && video.videoWidth && video.videoHeight) {
            const needsFace = currentFilter.tier === 2 || Boolean(currentFilter.hybridFaceMask);
            if (needsFace && tracker.ready && !faceDisabledRef.current) {
              detectSkipRef.current = (detectSkipRef.current + 1) % 2;
              if (detectSkipRef.current === 0) {
                lastFace = tracker.detect(video, now);
                setFaceDetected(Boolean(lastFace));
              }
            } else if (!needsFace) {
              lastFace = null;
            }

            engine.render(
              canvas,
              video,
              currentFilter,
              intensityRef.current,
              needsFace && !faceDisabledRef.current ? lastFace : null,
              (now - startTime) / 1000,
            );

            // Performance watchdog: disable face tracking if frame time > 50 ms for 3 seconds.
            const frameMs = performance.now() - frameStart;
            if (needsFace && !faceDisabledRef.current) {
              if (frameMs > WATCHDOG_FRAME_TIME_MS) {
                if (slowStartRef.current === null) slowStartRef.current = now;
                else if (now - slowStartRef.current >= WATCHDOG_DURATION_MS) {
                  faceDisabledRef.current = true;
                  setFaceModelFailed(true);
                  setNotice("Face tracking disabled to keep preview smooth. Color filters remain active.");
                }
              } else {
                slowStartRef.current = null;
              }
            }
          }
        };

        const rVfc = (video as HTMLVideoElement & {
          requestVideoFrameCallback?: (cb: (now: number) => void) => number;
        }).requestVideoFrameCallback;
        if (typeof rVfc === "function") {
          const schedule = () => {
            if (cancelled) return;
            rVfc.call(video, (now) => {
              renderLoop(now);
              schedule();
            });
          };
          schedule();
        } else {
          const rafSchedule = (now: number) => {
            if (cancelled) return;
            renderLoop(now);
            rafRef.current = requestAnimationFrame(rafSchedule);
          };
          rafRef.current = requestAnimationFrame(rafSchedule);
        }
      } catch {
        setError("Camera or microphone permission was denied.");
      }
    }

    void init();
    return () => {
      cancelled = true;
      // Reset filter selection on close (never persisted to storage)
      filterRef.current = NORMAL_FILTER;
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
        if (!canSendToChat) {
          void onSaveToMedia(compressed, viewLimit).catch(() => undefined);
        }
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
      if (!canSendToChat) {
        void onSaveToMedia(file, viewLimit).catch(() => undefined);
      }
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

  async function runSend() {
    if (!capturedFile || actionBusy || busy) return;
    setActionBusy(true);
    setError("");
    try {
      await onSendToChat(capturedFile, viewLimit);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Upload failed.");
    } finally {
      setActionBusy(false);
    }
  }

  const isDisabled = actionBusy || busy;
  const visibleWomen = hasWebGL2 ? WOMEN_FILTERS : WOMEN_FILTERS.filter((f) => f.tier === 1);
  const visibleMen = hasWebGL2 ? MEN_FILTERS : MEN_FILTERS.filter((f) => f.tier === 1);
  const showFaceHint =
    !capturedFile && activeFilter.tier === 2 && !faceModelFailed && !faceDetected && ready;

  return (
    <div className="camera-filter-panel">
      {error ? <div className="inline-error">{error}</div> : null}
      {notice ? <div className="camera-notice">{notice}</div> : null}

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
        {showFaceHint ? <span className="camera-face-hint">Move your face into frame</span> : null}
        {!capturedFile && activeFilter.tier === 2 && faceModelFailed ? (
          <span className="camera-face-hint">Filters unavailable on this device</span>
        ) : null}
      </div>

      {!capturedFile ? (
        <>
          <div className="filter-strip-scroll" role="radiogroup" aria-label="Camera filters">
            <div className="filter-group">
              <span className="filter-group-label">&nbsp;</span>
              <div className="filter-group-row">
                <button
                  type="button"
                  role="radio"
                  aria-checked={selectedId === NORMAL_FILTER.id}
                  className={`filter-chip${selectedId === NORMAL_FILTER.id ? " is-active" : ""}`}
                  onClick={() => selectFilter(NORMAL_FILTER)}
                >
                  <span className="filter-swatch" style={{ background: NORMAL_FILTER.swatch }} />
                  <span>Normal</span>
                </button>
              </div>
            </div>

            <div className="filter-group">
              <span className="filter-group-label">For Women</span>
              <div className="filter-group-row">
                {visibleWomen.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    role="radio"
                    aria-checked={selectedId === f.id}
                    className={`filter-chip${selectedId === f.id ? " is-active" : ""}`}
                    onClick={() => selectFilter(f)}
                  >
                    <span className="filter-swatch" style={{ background: f.swatch }}>
                      {f.tier === 2 ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={f.thumbnail} alt="" className="filter-swatch-img" />
                      ) : null}
                    </span>
                    <span>{f.label}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="filter-group">
              <span className="filter-group-label">For Men</span>
              <div className="filter-group-row">
                {visibleMen.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    role="radio"
                    aria-checked={selectedId === f.id}
                    className={`filter-chip${selectedId === f.id ? " is-active" : ""}`}
                    onClick={() => selectFilter(f)}
                  >
                    <span className="filter-swatch" style={{ background: f.swatch }}>
                      {f.tier === 2 ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={f.thumbnail} alt="" className="filter-swatch-img" />
                      ) : null}
                    </span>
                    <span>{f.label}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>

          {activeFilter.hasIntensitySlider ? (
            <label className="filter-intensity-row">
              <span>Intensity</span>
              <input
                type="range"
                min={0}
                max={100}
                value={intensity}
                onChange={(event) => setIntensity(Number(event.target.value))}
                aria-label="Filter intensity"
              />
              <small>{intensity}%</small>
            </label>
          ) : null}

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

      <div className="recorder-actions camera-actions">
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
            {canSendToChat ? (
              <button type="button" className="recorder-btn recorder-btn-primary" disabled={isDisabled} onClick={() => void runSend()}>
                {isDisabled ? <LoaderCircle size={15} className="spin" /> : <Send size={15} />} Send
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
