"use client";

import { Eye, EyeOff, Image as ImageIcon, LoaderCircle, Mic, Trash2, Video } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import type { ProtectedMediaMeta } from "./protected-media-viewer";

export type MediaGridItem = ProtectedMediaMeta & {
  ownerId: string;
  senderId: string | null;
  chatName: string | null;
  conversationId: string | null;
  messageId: string | null;
  attachmentId: string;
  fileName: string;
  contentType: string;
  size: number;
  caption: string;
  createdAt: string;
};

type MediaDayGroup = { date: string; items: MediaGridItem[] };
type MediaChatGroup = { chatName: string; conversationId: string | null; days: MediaDayGroup[] };

type Props = {
  onOpenMedia: (item: MediaGridItem) => void;
  onNotify?: (message: string) => void;
  refreshKey?: number;
};

export function MediaGridPanel({ onOpenMedia, onNotify, refreshKey = 0 }: Props) {
  const [groups, setGroups] = useState<MediaChatGroup[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [deletingId, setDeletingId] = useState("");

  const load = useCallback(async (signal?: AbortSignal) => {
    const res = await fetch("/api/media", { signal });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error ?? "Could not load Media.");
    return (data.groups ?? []) as MediaChatGroup[];
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    load(controller.signal)
      .then((nextGroups) => {
        if (active) {
          setError("");
          setGroups(nextGroups);
          setLoading(false);
        }
      })
      .catch((cause: unknown) => {
        if (!active || (cause instanceof Error && cause.name === "AbortError")) return;
        setError(cause instanceof Error ? cause.message : "Could not load Media.");
        setLoading(false);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [load, refreshKey]);

  async function deleteItem(item: MediaGridItem) {
    const confirmed = window.confirm(
      "Delete this media item? It will be permanently removed for both people.",
    );
    if (!confirmed) return;
    setDeletingId(item.id);
    setError("");
    try {
      const res = await fetch(`/api/media/${item.id}`, { method: "DELETE" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Could not delete media.");
      setGroups((prev) =>
        prev
          .map((g) => ({
            ...g,
            days: g.days
              .map((d) => ({ ...d, items: d.items.filter((entry) => entry.id !== item.id) }))
              .filter((d) => d.items.length > 0),
          }))
          .filter((g) => g.days.length > 0),
      );
      onNotify?.("Media removed for both people.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not delete media.");
    } finally {
      setDeletingId("");
    }
  }

  if (loading && groups.length === 0) {
    return (
      <div className="media-grid-empty">
        <LoaderCircle size={18} className="spin" /> Loading Media...
      </div>
    );
  }

  return (
    <div className="media-grid-panel">
      {error ? <div className="inline-error">{error}</div> : null}
      {groups.length === 0 ? (
        <div className="media-grid-empty">
          <ImageIcon size={24} />
          <strong>No media yet</strong>
          <small>Photos, videos, and voice notes you send or save appear here grouped by chat and date.</small>
        </div>
      ) : (
        groups.map((group) => (
          <div className="media-chat-group" key={group.chatName}>
            <h3>{group.chatName}</h3>
            {group.days.map((day) => (
              <div className="media-day-group" key={`${group.chatName}-${day.date}`}>
                <span className="media-day-label">{day.date}</span>
                <div className="media-grid">
                  {day.items.map((item) => {
                    const isExpired = item.status === "EXPIRED";
                    return (
                      <div className={`media-card${isExpired ? " is-expired" : ""}`} key={item.id}>
                        <button
                          type="button"
                          className="media-card-open"
                          disabled={isExpired}
                          onClick={() => onOpenMedia(item)}
                        >
                          <span className="media-card-icon">
                            {isExpired ? (
                              <EyeOff size={20} />
                            ) : item.kind === "VIDEO" ? (
                              <Video size={20} />
                            ) : item.kind === "AUDIO" ? (
                              <Mic size={20} />
                            ) : (
                              <ImageIcon size={20} />
                            )}
                          </span>
                          <strong className="media-card-title">{item.caption || item.fileName}</strong>
                          <small className="media-card-meta">
                            {isExpired ? (
                              "Expired"
                            ) : (
                              <>
                                <Eye size={11} />{" "}
                                {item.viewLimit === null
                                  ? "Unlimited"
                                  : `${item.viewsUsed}/${item.viewLimit} views`}
                              </>
                            )}
                          </small>
                        </button>
                        <button
                          type="button"
                          className="media-card-delete"
                          disabled={deletingId === item.id}
                          onClick={() => void deleteItem(item)}
                          aria-label={`Delete ${item.fileName}`}
                          title="Delete for both people"
                        >
                          {deletingId === item.id ? (
                            <LoaderCircle size={13} className="spin" />
                          ) : (
                            <Trash2 size={13} />
                          )}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        ))
      )}
    </div>
  );
}
