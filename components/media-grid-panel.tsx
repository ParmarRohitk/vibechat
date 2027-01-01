"use client";

import { Bookmark, Eye, EyeOff, Image as ImageIcon, LoaderCircle, Mic, Trash2, Video } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { ConfirmDialog } from "./confirm-dialog";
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
  bookmarkedAt?: string | null;
};

type MediaDayGroup = { date: string; items: MediaGridItem[] };
type MediaChatGroup = { chatName: string; conversationId: string | null; days: MediaDayGroup[] };

type Props = {
  onOpenMedia: (item: MediaGridItem) => void;
  onNotify?: (message: string) => void;
  refreshKey?: number;
  initialView?: "all" | "bookmarked";
};

  export function MediaGridPanel({ onOpenMedia, onNotify, refreshKey = 0, initialView = "all" }: Props) {
    const [view, setView] = useState<"all" | "bookmarked">(initialView);
    const [groups, setGroups] = useState<MediaChatGroup[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [deletingId, setDeletingId] = useState("");
    const [confirmDeleteItem, setConfirmDeleteItem] = useState<MediaGridItem | null>(null);
    const [bookmarkingId, setBookmarkingId] = useState("");

    const load = useCallback(async (selectedView: "all" | "bookmarked", signal?: AbortSignal) => {
      const query = selectedView === "bookmarked" ? "?bookmarked=1" : "";
      const res = await fetch(`/api/media${query}`, { signal });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Could not load Media.");
      return (data.groups ?? []) as MediaChatGroup[];
    }, []);

    useEffect(() => {
      const controller = new AbortController();
      let active = true;
      load(view, controller.signal)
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
    }, [load, refreshKey, view]);

    function removeFromVisibleGroups(itemId: string) {
      setGroups((prev) =>
        prev
          .map((g) => ({
            ...g,
            days: g.days
              .map((d) => ({ ...d, items: d.items.filter((entry) => entry.id !== itemId) }))
              .filter((d) => d.items.length > 0),
          }))
          .filter((g) => g.days.length > 0),
      );
    }

    async function toggleBookmark(item: MediaGridItem) {
      const nextBookmarked = view !== "bookmarked";
      setBookmarkingId(item.id);
      setError("");
      try {
        const res = await fetch(`/api/media/${item.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ bookmarked: nextBookmarked }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error ?? "Could not update bookmark.");
        // Hide from current list immediately after bookmarking (or unbookmarking)
        removeFromVisibleGroups(item.id);
        onNotify?.(nextBookmarked ? "Bookmarked and hidden from Media." : "Moved back to Media.");
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "Could not update bookmark.");
      } finally {
        setBookmarkingId("");
      }
    }

    async function deleteItem(item: MediaGridItem) {
      setDeletingId(item.id);
      setError("");
      try {
        const res = await fetch(`/api/media/${item.id}`, { method: "DELETE" });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error ?? "Could not delete media.");
        removeFromVisibleGroups(item.id);
        setConfirmDeleteItem(null);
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
        <div className="media-filter-tabs" role="tablist" aria-label="Media view">
          <button
            type="button"
            role="tab"
            aria-selected={view === "all"}
            className={`media-filter-tab${view === "all" ? " is-active" : ""}`}
            onClick={() => {
              setLoading(true);
              setView("all");
            }}
          >
            Media
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={view === "bookmarked"}
            className={`media-filter-tab${view === "bookmarked" ? " is-active" : ""}`}
            onClick={() => {
              setLoading(true);
              setView("bookmarked");
            }}
          >
            <Bookmark size={12} /> Bookmarked
          </button>
        </div>
        {error ? <div className="inline-error">{error}</div> : null}
        {groups.length === 0 ? (
          <div className="media-grid-empty">
            {view === "bookmarked" ? <Bookmark size={24} /> : <ImageIcon size={24} />}
            <strong>{view === "bookmarked" ? "No bookmarked media" : "No media yet"}</strong>
            <small>
              {view === "bookmarked"
                ? "Items you bookmark are hidden from Media and saved privately here."
                : "Photos, videos, and voice notes you send or save appear here grouped by chat and date."}
            </small>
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
                            {/* <strong className="media-card-title">{item.caption || item.fileName}</strong> */}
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
                          <div className="media-card-actions">
                            <button
                              type="button"
                              className={`media-card-bookmark${view === "bookmarked" ? " is-active" : ""}`}
                              disabled={bookmarkingId === item.id}
                              onClick={() => void toggleBookmark(item)}
                              aria-label={view === "bookmarked" ? `Remove bookmark for ${item.fileName}` : `Bookmark ${item.fileName}`}
                              title={view === "bookmarked" ? "Move back to Media" : "Bookmark & hide"}
                            >
                              {bookmarkingId === item.id ? (
                                <LoaderCircle size={12} className="spin" />
                              ) : (
                                <Bookmark size={12} fill={view === "bookmarked" ? "currentColor" : "none"} />
                              )}
                            </button>
                            <button
                              type="button"
                              className="media-card-delete"
                              disabled={deletingId === item.id}
                              onClick={() => setConfirmDeleteItem(item)}
                              aria-label={`Delete ${item.fileName}`}
                              title="Delete for both people"
                            >
                              {deletingId === item.id ? (
                                <LoaderCircle size={12} className="spin" />
                              ) : (
                                <Trash2 size={12} />
                              )}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          ))
        )}
        <ConfirmDialog
          open={Boolean(confirmDeleteItem)}
          title="Delete media for both people?"
          description="This will permanently remove the photo, video, or audio for you and the other person."
          confirmLabel="Delete for both"
          danger
          busy={Boolean(confirmDeleteItem && deletingId === confirmDeleteItem.id)}
          onCancel={() => setConfirmDeleteItem(null)}
          onConfirm={() => {
            if (confirmDeleteItem) void deleteItem(confirmDeleteItem);
          }}
        />
      </div>
    );
  }
