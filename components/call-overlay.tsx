"use client";

import { useEffect, useRef, useState } from "react";
import {
  Mic,
  MicOff,
  Phone,
  PhoneOff,
  Video,
  VideoOff,
  Volume2,
} from "lucide-react";

export type CallState = {
  callId: string;
  conversationId: string;
  callType: "voice" | "video";
  status: "outgoing" | "incoming" | "connecting" | "reconnecting" | "connected";
  partner: {
    id: string;
    name: string | null;
    username?: string | null;
    image?: string | null;
  };
  offerSdp?: RTCSessionDescriptionInit;
};

type Props = {
  call: CallState;
  localStream: MediaStream | null;
  remoteStream: MediaStream | null;
  micMuted: boolean;
  cameraOff: boolean;
  elapsedSeconds: number;
  onAccept: () => void;
  onReject: () => void;
  onHangup: () => void;
  onToggleMic: () => void;
  onToggleCamera: () => void;
};

function formatDuration(totalSeconds: number) {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function displayHandle(partner: CallState["partner"]) {
  if (partner.username) return `@${partner.username}`;
  return partner.name ?? "member";
}

function initials(label: string) {
  return (
    label
      .replace(/^@/, "")
      .split(/[\s_]+/)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase() ?? "")
      .join("") || "?"
  );
}

export function CallOverlay({
  call,
  localStream,
  remoteStream,
  micMuted,
  cameraOff,
  elapsedSeconds,
  onAccept,
  onReject,
  onHangup,
  onToggleMic,
  onToggleCamera,
}: Props) {
  const localVideoRef = useRef<HTMLVideoElement>(null);
  const remoteVideoRef = useRef<HTMLVideoElement>(null);
  const remoteAudioRef = useRef<HTMLAudioElement>(null);
  const [audioBlocked, setAudioBlocked] = useState(false);

  const isVideo = call.callType === "video";
  const showRemoteVideo = Boolean(isVideo && remoteStream);

  // Attach local video stream whenever stream/status/camera state changes
  useEffect(() => {
    const el = localVideoRef.current;
    if (!el) return;
    if (el.srcObject !== localStream) {
      el.srcObject = localStream;
    }
    if (localStream) {
      void el.play().catch(() => undefined);
    }
  }, [localStream, call.status, cameraOff, showRemoteVideo]);

  // Attach remote stream to a SINGLE active media element (video OR audio) to prevent echo/double playback
  useEffect(() => {
    if (showRemoteVideo) {
      const audioEl = remoteAudioRef.current;
      if (audioEl) {
        audioEl.srcObject = null;
      }
      const videoEl = remoteVideoRef.current;
      if (!videoEl || !remoteStream) return;
      if (videoEl.srcObject !== remoteStream) {
        videoEl.srcObject = remoteStream;
      }
      videoEl.muted = false;
      videoEl.volume = 1;
      void videoEl
        .play()
        .then(() => setAudioBlocked(false))
        .catch(() => setAudioBlocked(true));
      return;
    }

    const videoEl = remoteVideoRef.current;
    if (videoEl) {
      videoEl.srcObject = null;
    }
    const audioEl = remoteAudioRef.current;
    if (!audioEl || !remoteStream) return;
    if (audioEl.srcObject !== remoteStream) {
      audioEl.srcObject = remoteStream;
    }
    audioEl.muted = false;
    audioEl.volume = 1;
    void audioEl
      .play()
      .then(() => setAudioBlocked(false))
      .catch(() => setAudioBlocked(true));
  }, [remoteStream, showRemoteVideo, call.status]);

  function unlockAudio() {
    const el = showRemoteVideo ? remoteVideoRef.current : remoteAudioRef.current;
    if (!el) return;
    el.muted = false;
    el.volume = 1;
    void el
      .play()
      .then(() => setAudioBlocked(false))
      .catch(() => undefined);
  }

  const handle = displayHandle(call.partner);
  const statusText =
    call.status === "incoming"
      ? `Incoming ${isVideo ? "video" : "voice"} call...`
      : call.status === "outgoing"
        ? `Calling ${handle}...`
        : call.status === "connecting"
          ? "Connecting..."
          : call.status === "reconnecting"
            ? "Reconnecting..."
            : formatDuration(elapsedSeconds);

  return (
    <div
      className="call-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={`${isVideo ? "Video" : "Voice"} call with ${handle}`}
    >
      <div className={`call-card${showRemoteVideo ? " call-card-video" : ""}`}>
        {/* Only active when NOT rendering the remote video element (prevents duplicate audio echo) */}
        <audio ref={remoteAudioRef} autoPlay playsInline style={{ display: "none" }} />

        {showRemoteVideo ? (
          <div className="call-video-stage">
            <video
              ref={remoteVideoRef}
              autoPlay
              playsInline
              className="call-remote-video"
            />
            <div className="call-video-hud">
              <strong>{handle}</strong>
              <span>{statusText}</span>
            </div>
            {localStream ? (
              <video
                ref={localVideoRef}
                autoPlay
                playsInline
                muted
                className={`call-local-video${cameraOff ? " call-video-hidden" : ""}`}
              />
            ) : null}
          </div>
        ) : (
          <div className="call-voice-stage">
            <div
              className={`call-avatar-ring${call.status === "incoming" || call.status === "outgoing" ? " call-ring-pulse" : ""}`}
            >
              {call.partner.image ? (
                <span
                  className="call-avatar"
                  style={{ backgroundImage: `url("${call.partner.image}")` }}
                  aria-label={handle}
                />
              ) : (
                <span className="call-avatar call-avatar-initials">
                  {initials(handle)}
                </span>
              )}
            </div>
            <h2>{handle}</h2>
            <p className="call-status-text">{statusText}</p>
            {isVideo && localStream && !cameraOff ? (
              <video
                ref={localVideoRef}
                autoPlay
                playsInline
                muted
                className="call-local-preview"
              />
            ) : null}
          </div>
        )}

        {audioBlocked ? (
          <button type="button" className="call-unmute-btn" onClick={unlockAudio}>
            <Volume2 size={15} /> Tap to enable sound
          </button>
        ) : null}

        <div className="call-controls">
          {call.status === "incoming" ? (
            <>
              <button
                type="button"
                className="call-btn call-btn-decline"
                onClick={onReject}
                aria-label="Decline call"
              >
                <PhoneOff size={20} />
              </button>
              <button
                type="button"
                className="call-btn call-btn-accept"
                onClick={onAccept}
                aria-label="Accept call"
              >
                {isVideo ? <Video size={20} /> : <Phone size={20} />}
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                className={`call-btn${micMuted ? " call-btn-muted" : ""}`}
                onClick={onToggleMic}
                aria-label={micMuted ? "Unmute microphone" : "Mute microphone"}
              >
                {micMuted ? <MicOff size={19} /> : <Mic size={19} />}
              </button>
              {isVideo ? (
                <button
                  type="button"
                  className={`call-btn${cameraOff ? " call-btn-muted" : ""}`}
                  onClick={onToggleCamera}
                  aria-label={cameraOff ? "Turn camera on" : "Turn camera off"}
                >
                  {cameraOff ? <VideoOff size={19} /> : <Video size={19} />}
                </button>
              ) : null}
              <button
                type="button"
                className="call-btn call-btn-decline"
                onClick={onHangup}
                aria-label="End call"
              >
                <PhoneOff size={20} />
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
