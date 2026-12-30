"use client";

import { useEffect, useRef } from "react";
import {
  Mic,
  MicOff,
  Phone,
  PhoneOff,
  Video,
  VideoOff,
} from "lucide-react";

export type CallState = {
  callId: string;
  conversationId: string;
  callType: "voice" | "video";
  status: "outgoing" | "incoming" | "connecting" | "connected";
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
  return label
    .replace(/^@/, "")
    .split(/[\s_]+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("") || "?";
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

  useEffect(() => {
    if (localVideoRef.current) {
      localVideoRef.current.srcObject = localStream;
    }
  }, [localStream]);

  useEffect(() => {
    if (remoteVideoRef.current) {
      remoteVideoRef.current.srcObject = remoteStream;
    }
    if (remoteAudioRef.current) {
      remoteAudioRef.current.srcObject = remoteStream;
    }
  }, [remoteStream]);

  const handle = displayHandle(call.partner);
  const isVideo = call.callType === "video";
  const statusText =
    call.status === "incoming"
      ? `Incoming ${isVideo ? "video" : "voice"} call...`
      : call.status === "outgoing"
        ? `Calling ${handle}...`
        : call.status === "connecting"
          ? "Connecting..."
          : formatDuration(elapsedSeconds);

  return (
    <div className="call-backdrop" role="dialog" aria-modal="true" aria-label={`${isVideo ? "Video" : "Voice"} call with ${handle}`}>
      <div className={`call-card${isVideo && call.status === "connected" ? " call-card-video" : ""}`}>
        {/* Hidden audio sink ensures voice works reliably even when video element is not mounted */}
        <audio ref={remoteAudioRef} autoPlay playsInline />

        {isVideo && remoteStream ? (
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
            <div className={`call-avatar-ring${call.status === "incoming" || call.status === "outgoing" ? " call-ring-pulse" : ""}`}>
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
