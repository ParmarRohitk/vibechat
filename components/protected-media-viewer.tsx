"use client";

import { Bookmark, EyeOff, LoaderCircle, X } from "lucide-react";
import { useEffect, useState } from "react";

export type ProtectedMediaMeta = {
  id: string;
  kind: "PHOTO" | "VIDEO" | "AUDIO";
  fileName?: string;
  viewLimit: number | null;
  viewsUsed: number;
  status: "ACTIVE" | "EXPIRED";
  bookmarkedAt?: string | null;
};

type Props = {
  media: ProtectedMediaMeta;
  viewerUsername: string;
  onClose: () => void;
  onExpired?: (mediaId: string) => void;
  onBookmarked?: (mediaId: string, bookmarked: boolean) => void;
};

function formatHeaderDateTime(date: Date) {
  const day = date.getDate();
  const months = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
  const month = months[date.getMonth()];
  const year = date.getFullYear();
  const hours24 = date.getHours();
  const period = hours24 >= 12 ? "PM" : "AM";
  const hours12 = String(hours24 % 12 || 12).padStart(2, "0");
  const minutes = String(date.getMinutes()).padStart(2, "0");
  return `${day} ${month} ${year} ${hours12}:${minutes}${period}`;
}

/**
 * Displays protected media streamed exclusively from GET /api/media/[mediaId]/stream.
 * Shows metadata + viewer username + timestamp cleanly in the top-left header (nothing overlaid on the media).
 */
export function ProtectedMediaViewer({ media, viewerUsername, onClose, onExpired, onBookmarked }: Props) {
  const [obscured, setObscured] = useState(false);
  const [expired, setExpired] = useState(media.status === "EXPIRED");
  const [loading, setLoading] = useState(media.status !== "EXPIRED");
  const [timestamp, setTimestamp] = useState(() => formatHeaderDateTime(new Date()));
  const [isBookmarked, setIsBookmarked] = useState(Boolean(media.bookmarkedAt));
  const [bookmarkBusy, setBookmarkBusy] = useState(false);

  async function toggleBookmark() {
    if (bookmarkBusy) return;
    const next = !isBookmarked;
    setBookmarkBusy(true);
    try {
      const res = await fetch(`/api/media/${media.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bookmarked: next }),
      });
      if (!res.ok) return;
      setIsBookmarked(next);
      onBookmarked?.(media.id, next);
      if (next) onClose();
    } finally {
      setBookmarkBusy(false);
    }
  }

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
      setTimestamp(formatHeaderDateTime(new Date()));
    }, 30_000);

    return () => {
      document.removeEventListener("visibilitychange", syncVisibility);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("focus", onFocus);
      clearInterval(tick);
    };
  }, []);

  const safeHandle = viewerUsername.startsWith("@") ? viewerUsername : `@${viewerUsername}`;
  const viewText =
    media.viewLimit !== null ? `${media.viewsUsed}/${media.viewLimit} views` : "Unlimited";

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
          <span className="protected-viewer-meta">
            <strong>{media.kind}</strong> {viewText} &nbsp;{safeHandle}&nbsp; {timestamp}
          </span>
          <div className="protected-viewer-actions">
            <button
              type="button"
              className={`icon-button${isBookmarked ? " bookmark-active" : ""}`}
              disabled={bookmarkBusy}
              onClick={() => void toggleBookmark()}
              aria-label={isBookmarked ? "Remove bookmark" : "Bookmark and hide"}
              title={isBookmarked ? "Remove bookmark" : "Bookmark & hide"}
            >
              <Bookmark size={17} fill={isBookmarked ? "currentColor" : "none"} />
            </button>
            <button type="button" className="icon-button" onClick={onClose} aria-label="Close media viewer">
              <X size={19} />
            </button>
          </div>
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
            </>
          )}
        </div>
      </section>
    </div>
  );
}
