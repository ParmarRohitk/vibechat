"use client";

import { EyeOff, LoaderCircle, X } from "lucide-react";
import { useEffect, useState } from "react";

export type ProtectedMediaMeta = {
  id: string;
  kind: "PHOTO" | "VIDEO" | "AUDIO";
  fileName?: string;
  viewLimit: number | null;
  viewsUsed: number;
  status: "ACTIVE" | "EXPIRED";
};

type Props = {
  media: ProtectedMediaMeta;
  viewerUsername: string;
  onClose: () => void;
  onExpired?: (mediaId: string) => void;
};

/**
 * Displays protected media streamed exclusively from GET /api/media/[mediaId]/stream.
 * Includes anti-capture deterrents: no download links, disabled context menu/drag/selection,
 * visibility/focus blur shield, and viewer username + timestamp watermark.
 */
export function ProtectedMediaViewer({ media, viewerUsername, onClose, onExpired }: Props) {
  const [obscured, setObscured] = useState(false);
  const [expired, setExpired] = useState(media.status === "EXPIRED");
  const [loading, setLoading] = useState(media.status !== "EXPIRED");
  const [timestamp, setTimestamp] = useState(() => new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }));

  const streamUrl = `/api/media/${media.id}/stream`;

  useEffect(() => {
    const syncVisibility = () => {
      setObscured(document.visibilityState === "hidden" || !document.hasFocus());
    };
    const onBlur = () => setObscured(true);
    const onFocus = () => setObscured(document.visibilityState === "hidden");

    document.addEventListener("visibilitychange", syncVisibility);
    window.addEventListener("blur", onBlur);
    window.addEventListener("focus", onFocus);

    const tick = setInterval(() => {
      setTimestamp(new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }));
    }, 30_000);

    return () => {
      document.removeEventListener("visibilitychange", syncVisibility);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("focus", onFocus);
      clearInterval(tick);
    };
  }, []);

  const watermarkText = `${viewerUsername.startsWith("@") ? viewerUsername : `@${viewerUsername}`} · ${timestamp}`;

  const preventCapture = (event: React.SyntheticEvent) => {
    event.preventDefault();
  };

  return (
    <div
      className="modal-backdrop protected-viewer-backdrop"
      onMouseDown={(event) => event.target === event.currentTarget && onClose()}
      onContextMenu={preventCapture}
    >
      <section
        className="protected-viewer-card"
        role="dialog"
        aria-modal="true"
        aria-label="Protected media viewer"
        onContextMenu={preventCapture}
        onDragStart={preventCapture}
      >
        <div className="protected-viewer-header">
          <span>
            {media.kind}
            {media.viewLimit !== null ? ` · ${media.viewsUsed}/${media.viewLimit} views` : " · Unlimited"}
          </span>
          <button type="button" className="icon-button" onClick={onClose} aria-label="Close media viewer">
            <X size={19} />
          </button>
        </div>

        <div className={`protected-viewer-stage${obscured ? " is-obscured" : ""}`}>
          {expired ? (
            <div className="protected-viewer-expired">
              <EyeOff size={28} />
              <strong>Expired</strong>
              <small>This media has reached its view limit.</small>
            </div>
          ) : (
            <>
              {loading ? (
                <div className="protected-viewer-loading">
                  <LoaderCircle size={22} className="spin" />
                </div>
              ) : null}

              {media.kind === "PHOTO" ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={streamUrl}
                  alt={media.fileName || "Protected photo"}
                  draggable={false}
                  className="protected-media-element"
                  onContextMenu={preventCapture}
                  onDragStart={preventCapture}
                  onLoad={() => setLoading(false)}
                  onError={() => {
                    setLoading(false);
                    setExpired(true);
                    onExpired?.(media.id);
                  }}
                />
              ) : media.kind === "VIDEO" ? (
                <video
                  src={streamUrl}
                  controls
                  playsInline
                  controlsList="nodownload noplaybackrate"
                  disablePictureInPicture
                  draggable={false}
                  className="protected-media-element"
                  onContextMenu={preventCapture}
                  onLoadedData={() => setLoading(false)}
                  onError={() => {
                    setLoading(false);
                    setExpired(true);
                    onExpired?.(media.id);
                  }}
                />
              ) : (
                <audio
                  src={streamUrl}
                  controls
                  controlsList="nodownload"
                  className="protected-audio-element"
                  onContextMenu={preventCapture}
                  onLoadedData={() => setLoading(false)}
                  onError={() => {
                    setLoading(false);
                    setExpired(true);
                    onExpired?.(media.id);
                  }}
                />
              )}

              <div className="protected-watermark" aria-hidden="true">
                {Array.from({ length: 6 }).map((_, idx) => (
                  <span key={idx}>{watermarkText}</span>
                ))}
              </div>
            </>
          )}
        </div>
      </section>
    </div>
  );
}
