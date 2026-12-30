"use client";

import { Mic, RotateCcw, Send, Square, Video, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

type Props = {
  mode: "voice" | "video";
  busy?: boolean;
  onCancel: () => void;
  onSend: (file: File) => Promise<void> | void;
};

function pickMimeType(mode: "voice" | "video"): { mimeType: string; ext: string; baseType: string } {
  const candidates =
    mode === "voice"
      ? [
          { mimeType: "audio/webm;codecs=opus", ext: "webm", baseType: "audio/webm" },
          { mimeType: "audio/webm", ext: "webm", baseType: "audio/webm" },
          { mimeType: "audio/mp4", ext: "m4a", baseType: "audio/mp4" },
          { mimeType: "audio/ogg;codecs=opus", ext: "ogg", baseType: "audio/ogg" },
        ]
      : [
          { mimeType: "video/webm;codecs=vp8,opus", ext: "webm", baseType: "video/webm" },
          { mimeType: "video/webm", ext: "webm", baseType: "video/webm" },
          { mimeType: "video/mp4", ext: "mp4", baseType: "video/mp4" },
        ];
  if (typeof MediaRecorder !== "undefined" && typeof MediaRecorder.isTypeSupported === "function") {
    for (const candidate of candidates) {
      if (MediaRecorder.isTypeSupported(candidate.mimeType)) {
        return candidate;
      }
    }
  }
  return mode === "voice"
    ? { mimeType: "", ext: "webm", baseType: "audio/webm" }
    : { mimeType: "", ext: "webm", baseType: "video/webm" };
}

function formatTimer(seconds: number) {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function MediaRecorderModal({ mode, busy = false, onCancel, onSend }: Props) {
  const [status, setStatus] = useState<"idle" | "recording" | "preview" | "error">("idle");
  const [error, setError] = useState("");
  const [elapsed, setElapsed] = useState(0);
  const [previewUrl, setPreviewUrl] = useState("");
  const [recordedFile, setRecordedFile] = useState<File | null>(null);

  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const liveVideoRef = useRef<HTMLVideoElement | null>(null);
  const previewUrlRef = useRef("");
  const selectedFormatRef = useRef(pickMimeType(mode));

  const stopTracks = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (liveVideoRef.current) {
      liveVideoRef.current.srcObject = null;
    }
  }, []);

  const clearPreview = useCallback(() => {
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = "";
    }
    setPreviewUrl("");
    setRecordedFile(null);
  }, []);

  const startRecording = useCallback(async () => {
    setError("");
    clearPreview();
    setElapsed(0);

    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setError("Recording requires a modern browser over HTTPS or localhost.");
      setStatus("error");
      return;
    }
    if (typeof MediaRecorder === "undefined") {
      setError("Your browser does not support in-app media recording.");
      setStatus("error");
      return;
    }

    try {
      const constraints: MediaStreamConstraints =
        mode === "voice"
          ? {
              audio: {
                echoCancellation: true,
                noiseSuppression: true,
                autoGainControl: true,
              },
              video: false,
            }
          : {
              audio: {
                echoCancellation: true,
                noiseSuppression: true,
                autoGainControl: true,
              },
              video: {
                width: { ideal: 640, max: 1280 },
                height: { ideal: 480, max: 720 },
                facingMode: "user",
              },
            };

      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      streamRef.current = stream;
      if (mode === "video" && liveVideoRef.current) {
        liveVideoRef.current.srcObject = stream;
        void liveVideoRef.current.play().catch(() => undefined);
      }

      const format = pickMimeType(mode);
      selectedFormatRef.current = format;
      const recorder = format.mimeType
        ? new MediaRecorder(stream, { mimeType: format.mimeType })
        : new MediaRecorder(stream);

      chunksRef.current = [];
      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          chunksRef.current.push(event.data);
        }
      };
      recorder.onstop = () => {
        stopTracks();
        const blob = new Blob(chunksRef.current, { type: format.baseType });
        chunksRef.current = [];
        if (blob.size === 0) {
          setError("Nothing was recorded. Please try again.");
          setStatus("error");
          return;
        }
        const fileName = `${mode}-${Date.now()}.${format.ext}`;
        const file = new File([blob], fileName, { type: format.baseType });
        const url = URL.createObjectURL(blob);
        previewUrlRef.current = url;
        setRecordedFile(file);
        setPreviewUrl(url);
        setStatus("preview");
      };

      recorderRef.current = recorder;
      recorder.start(250);
      setStatus("recording");
      timerRef.current = setInterval(() => {
        setElapsed((sec) => {
          const next = sec + 1;
          if (next >= 120 && recorderRef.current?.state === "recording") {
            recorderRef.current.stop();
          }
          return next;
        });
      }, 1000);
    } catch {
      stopTracks();
      setError(
        mode === "video"
          ? "Camera or microphone permission was denied."
          : "Microphone permission was denied.",
      );
      setStatus("error");
    }
  }, [clearPreview, mode, stopTracks]);

  const stopRecording = useCallback(() => {
    if (recorderRef.current && recorderRef.current.state === "recording") {
      recorderRef.current.stop();
    } else {
      stopTracks();
    }
  }, [stopTracks]);

  useEffect(() => {
    return () => {
      if (recorderRef.current && recorderRef.current.state === "recording") {
        recorderRef.current.onstop = null;
        recorderRef.current.stop();
      }
      stopTracks();
      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current);
      }
    };
  }, [stopTracks]);

  return (
    <div className="recorder-panel">
      {error ? <div className="inline-error">{error}</div> : null}

      {mode === "video" && (status === "recording" || status === "idle") ? (
        <div className="recorder-video-stage">
          <video ref={liveVideoRef} muted playsInline autoPlay className="recorder-video-live" />
          {status === "recording" ? (
            <span className="recorder-live-pill">
              <i /> REC {formatTimer(elapsed)}
            </span>
          ) : (
            <span className="recorder-idle-hint">Tap Record to capture a video note (max 2 min)</span>
          )}
        </div>
      ) : null}

      {mode === "voice" && status !== "preview" ? (
        <div className={`recorder-voice-stage${status === "recording" ? " is-recording" : ""}`}>
          <span className="recorder-mic-ring">
            <Mic size={26} />
          </span>
          <strong>{status === "recording" ? formatTimer(elapsed) : "Ready to record"}</strong>
          <small>{status === "recording" ? "Recording voice note (max 2 min)..." : "Tap Record to start speaking"}</small>
        </div>
      ) : null}

      {status === "preview" && previewUrl ? (
        <div className="recorder-preview-stage">
          {mode === "voice" ? (
            <audio controls src={previewUrl} className="recorder-audio-preview" />
          ) : (
            <video controls playsInline src={previewUrl} className="recorder-video-preview" />
          )}
          <small>
            Duration {formatTimer(elapsed)} ·{" "}
            {recordedFile ? `${(recordedFile.size / 1024 / 1024).toFixed(2)} MB` : ""}
          </small>
        </div>
      ) : null}

      <div className="recorder-actions">
        {status === "recording" ? (
          <button type="button" className="recorder-btn recorder-btn-stop" onClick={stopRecording}>
            <Square size={15} fill="currentColor" /> Stop
          </button>
        ) : status === "preview" && recordedFile ? (
          <>
            <button
              type="button"
              className="recorder-btn recorder-btn-secondary"
              disabled={busy}
              onClick={() => void startRecording()}
            >
              <RotateCcw size={15} /> Re-record
            </button>
            <button
              type="button"
              className="recorder-btn recorder-btn-primary"
              disabled={busy}
              onClick={() => void onSend(recordedFile)}
            >
              <Send size={15} /> {busy ? "Sending..." : `Send ${mode === "voice" ? "voice note" : "video"}`}
            </button>
          </>
        ) : (
          <button type="button" className="recorder-btn recorder-btn-primary" onClick={() => void startRecording()}>
            {mode === "voice" ? <Mic size={16} /> : <Video size={16} />} Start recording
          </button>
        )}
        <button type="button" className="recorder-btn recorder-btn-secondary" disabled={busy} onClick={onCancel}>
          <X size={15} /> Cancel
        </button>
      </div>
    </div>
  );
}
