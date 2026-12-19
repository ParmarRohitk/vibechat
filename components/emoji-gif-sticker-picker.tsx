"use client";

import { useMemo, useState } from "react";
import { Clock, Search, Smile, Sparkles, Sticker } from "lucide-react";
import {
  EMOJI_ITEMS,
  GIF_ITEMS,
  STICKER_ITEMS,
  getFrequentItems,
  loadMediaUsage,
  recordMediaUsage,
  sortByUsage,
  type GifItem,
  type MediaKind,
  type StickerItem,
  type UsageMap,
} from "@/lib/media-picker";

type Props = {
  onSelectEmoji: (emoji: string) => void;
  onSelectSticker: (sticker: StickerItem) => void;
  onSelectGif: (gif: GifItem) => void;
};

type PickerTab = "emoji" | "gif" | "sticker";

export function EmojiGifStickerPicker({
  onSelectEmoji,
  onSelectSticker,
  onSelectGif,
}: Props) {
  const [tab, setTab] = useState<PickerTab>("emoji");
  const [query, setQuery] = useState("");
  const [usage, setUsage] = useState<UsageMap>(() => loadMediaUsage());

  const q = query.trim().toLowerCase();

  function track(kind: MediaKind, id: string) {
    setUsage((current) => recordMediaUsage(current, kind, id));
  }

  const frequentEmojis = useMemo(
    () => getFrequentItems(EMOJI_ITEMS, usage, "emoji", (item) => item.char, 8),
    [usage],
  );
  const filteredEmojis = useMemo(() => {
    const base = q
      ? EMOJI_ITEMS.filter(
          (item) =>
            item.keywords.includes(q) ||
            item.category.toLowerCase().includes(q) ||
            item.char.includes(q),
        )
      : EMOJI_ITEMS;
    // Deduplicate identical emojis while keeping order
    const seen = new Set<string>();
    const unique = base.filter((item) => {
      if (seen.has(item.char)) return false;
      seen.add(item.char);
      return true;
    });
    return sortByUsage(unique, usage, "emoji", (item) => item.char);
  }, [q, usage]);

  const frequentStickers = useMemo(
    () => getFrequentItems(STICKER_ITEMS, usage, "sticker", (item) => item.id, 4),
    [usage],
  );
  const filteredStickers = useMemo(() => {
    const base = q
      ? STICKER_ITEMS.filter(
          (item) =>
            item.label.toLowerCase().includes(q) || item.keywords.includes(q),
        )
      : STICKER_ITEMS;
    return sortByUsage(base, usage, "sticker", (item) => item.id);
  }, [q, usage]);

  const frequentGifs = useMemo(
    () => getFrequentItems(GIF_ITEMS, usage, "gif", (item) => item.id, 4),
    [usage],
  );
  const filteredGifs = useMemo(() => {
    const base = q
      ? GIF_ITEMS.filter(
          (item) =>
            item.label.toLowerCase().includes(q) || item.keywords.includes(q),
        )
      : GIF_ITEMS;
    return sortByUsage(base, usage, "gif", (item) => item.id);
  }, [q, usage]);

  return (
    <div className="media-picker" role="dialog" aria-label="Emoji, GIFs, and Stickers">
      <div className="media-picker-tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "emoji"}
          className={`media-tab${tab === "emoji" ? " media-tab-active" : ""}`}
          onClick={() => setTab("emoji")}
        >
          <Smile size={14} /> Emoji
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "gif"}
          className={`media-tab${tab === "gif" ? " media-tab-active" : ""}`}
          onClick={() => setTab("gif")}
        >
          <Sparkles size={14} /> GIFs
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "sticker"}
          className={`media-tab${tab === "sticker" ? " media-tab-active" : ""}`}
          onClick={() => setTab("sticker")}
        >
          <Sticker size={14} /> Stickers
        </button>
      </div>

      <div className="media-picker-search">
        <Search size={13} />
        <input
          type="text"
          placeholder={
            tab === "emoji"
              ? "Search emojis..."
              : tab === "gif"
                ? "Search GIFs..."
                : "Search stickers..."
          }
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </div>

      <div className="media-picker-body">
        {tab === "emoji" ? (
          <>
            {!q && frequentEmojis.length > 0 ? (
              <div className="media-section">
                <div className="media-section-title">
                  <Clock size={11} /> Most used &amp; recent
                </div>
                <div className="emoji-grid">
                  {frequentEmojis.map((item) => (
                    <button
                      key={`freq-${item.char}`}
                      type="button"
                      className="emoji-cell"
                      title={item.keywords}
                      onClick={() => {
                        track("emoji", item.char);
                        onSelectEmoji(item.char);
                      }}
                    >
                      {item.char}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
            <div className="media-section">
              <div className="media-section-title">
                {q ? "Results" : "All emojis"}
              </div>
              {filteredEmojis.length ? (
                <div className="emoji-grid">
                  {filteredEmojis.map((item) => (
                    <button
                      key={item.char}
                      type="button"
                      className="emoji-cell"
                      title={item.keywords}
                      onClick={() => {
                        track("emoji", item.char);
                        onSelectEmoji(item.char);
                      }}
                    >
                      {item.char}
                    </button>
                  ))}
                </div>
              ) : (
                <div className="media-empty">No emojis found</div>
              )}
            </div>
          </>
        ) : tab === "gif" ? (
          <>
            {!q && frequentGifs.length > 0 ? (
              <div className="media-section">
                <div className="media-section-title">
                  <Clock size={11} /> Most used &amp; recent
                </div>
                <div className="gif-grid">
                  {frequentGifs.map((gif) => (
                    <button
                      key={`freq-gif-${gif.id}`}
                      type="button"
                      className="gif-tile"
                      style={{
                        background: `linear-gradient(135deg, ${gif.from}, ${gif.to})`,
                      }}
                      onClick={() => {
                        track("gif", gif.id);
                        onSelectGif(gif);
                      }}
                    >
                      <span className={`gif-emoji gif-anim-${gif.animation}`}>
                        {gif.emoji}
                      </span>
                      <strong>{gif.label}</strong>
                      <em>GIF</em>
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
            <div className="media-section">
              <div className="media-section-title">
                {q ? "Results" : "Animated GIFs"}
              </div>
              {filteredGifs.length ? (
                <div className="gif-grid">
                  {filteredGifs.map((gif) => (
                    <button
                      key={gif.id}
                      type="button"
                      className="gif-tile"
                      style={{
                        background: `linear-gradient(135deg, ${gif.from}, ${gif.to})`,
                      }}
                      onClick={() => {
                        track("gif", gif.id);
                        onSelectGif(gif);
                      }}
                    >
                      <span className={`gif-emoji gif-anim-${gif.animation}`}>
                        {gif.emoji}
                      </span>
                      <strong>{gif.label}</strong>
                      <em>GIF</em>
                    </button>
                  ))}
                </div>
              ) : (
                <div className="media-empty">No GIFs found</div>
              )}
            </div>
          </>
        ) : (
          <>
            {!q && frequentStickers.length > 0 ? (
              <div className="media-section">
                <div className="media-section-title">
                  <Clock size={11} /> Most used &amp; recent
                </div>
                <div className="sticker-grid">
                  {frequentStickers.map((sticker) => (
                    <button
                      key={`freq-sticker-${sticker.id}`}
                      type="button"
                      className="sticker-tile"
                      style={{
                        background: sticker.bg,
                        color: sticker.accent,
                        borderColor: `${sticker.accent}33`,
                      }}
                      onClick={() => {
                        track("sticker", sticker.id);
                        onSelectSticker(sticker);
                      }}
                    >
                      <span className="sticker-emoji">{sticker.emoji}</span>
                      <strong>{sticker.label}</strong>
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
            <div className="media-section">
              <div className="media-section-title">
                {q ? "Results" : "All stickers"}
              </div>
              {filteredStickers.length ? (
                <div className="sticker-grid">
                  {filteredStickers.map((sticker) => (
                    <button
                      key={sticker.id}
                      type="button"
                      className="sticker-tile"
                      style={{
                        background: sticker.bg,
                        color: sticker.accent,
                        borderColor: `${sticker.accent}33`,
                      }}
                      onClick={() => {
                        track("sticker", sticker.id);
                        onSelectSticker(sticker);
                      }}
                    >
                      <span className="sticker-emoji">{sticker.emoji}</span>
                      <strong>{sticker.label}</strong>
                    </button>
                  ))}
                </div>
              ) : (
                <div className="media-empty">No stickers found</div>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
