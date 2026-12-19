export type MediaKind = "emoji" | "sticker" | "gif";

export type EmojiItem = {
  char: string;
  keywords: string;
  category: string;
};

export type StickerItem = {
  id: string;
  label: string;
  emoji: string;
  bg: string;
  accent: string;
  keywords: string;
};

export type GifItem = {
  id: string;
  label: string;
  emoji: string;
  from: string;
  to: string;
  animation: "bounce" | "pulse" | "wiggle" | "spin" | "float" | "pop";
  keywords: string;
};

export type UsageMap = Record<string, { count: number; lastUsed: number }>;

const STORAGE_KEY = "vibechat-media-usage-v1";

export const EMOJI_ITEMS: EmojiItem[] = [
  { char: "😊", keywords: "smile happy warm", category: "Smileys" },
  { char: "😂", keywords: "laugh lol funny tears", category: "Smileys" },
  { char: "🥰", keywords: "love hearts adore", category: "Smileys" },
  { char: "😍", keywords: "heart eyes crush", category: "Smileys" },
  { char: "🤣", keywords: "rofl laugh floor", category: "Smileys" },
  { char: "😘", keywords: "kiss love", category: "Smileys" },
  { char: "😎", keywords: "cool sunglasses", category: "Smileys" },
  { char: "🤩", keywords: "star struck excited", category: "Smileys" },
  { char: "🥳", keywords: "party celebrate birthday", category: "Smileys" },
  { char: "😇", keywords: "angel innocent halo", category: "Smileys" },
  { char: "😉", keywords: "wink flirt", category: "Smileys" },
  { char: "🤗", keywords: "hug warm", category: "Smileys" },
  { char: "🤔", keywords: "think hmm wonder", category: "Smileys" },
  { char: "🤭", keywords: "oops giggle shy", category: "Smileys" },
  { char: "😴", keywords: "sleep tired zzz", category: "Smileys" },
  { char: "😌", keywords: "relieved peaceful calm", category: "Smileys" },
  { char: "🥺", keywords: "please puppy eyes cute", category: "Smileys" },
  { char: "😭", keywords: "cry sad tears", category: "Smileys" },
  { char: "😢", keywords: "tear sad", category: "Smileys" },
  { char: "😤", keywords: "huff proud mad", category: "Smileys" },
  { char: "😡", keywords: "angry mad", category: "Smileys" },
  { char: "😱", keywords: "shock omg scream", category: "Smileys" },
  { char: "🤯", keywords: "mind blown wow", category: "Smileys" },
  { char: "😳", keywords: "blush surprised", category: "Smileys" },
  { char: "😏", keywords: "smirk cheeky", category: "Smileys" },
  { char: "🙄", keywords: "eye roll", category: "Smileys" },
  { char: "😬", keywords: "awkward grimace", category: "Smileys" },
  { char: "😅", keywords: "sweat nervous relief", category: "Smileys" },
  { char: "🙃", keywords: "upside down silly", category: "Smileys" },
  { char: "😜", keywords: "wink tongue playful", category: "Smileys" },
  { char: "🤪", keywords: "crazy goofy", category: "Smileys" },
  { char: "🤤", keywords: "drool yummy", category: "Smileys" },
  { char: "❤️", keywords: "red heart love", category: "Hearts" },
  { char: "🧡", keywords: "orange heart", category: "Hearts" },
  { char: "💛", keywords: "yellow heart", category: "Hearts" },
  { char: "💚", keywords: "green heart", category: "Hearts" },
  { char: "💙", keywords: "blue heart", category: "Hearts" },
  { char: "💜", keywords: "purple heart", category: "Hearts" },
  { char: "🩷", keywords: "pink heart", category: "Hearts" },
  { char: "🤍", keywords: "white heart", category: "Hearts" },
  { char: "💖", keywords: "sparkle heart", category: "Hearts" },
  { char: "💗", keywords: "growing heart", category: "Hearts" },
  { char: "💓", keywords: "beating heart", category: "Hearts" },
  { char: "💞", keywords: "revolving hearts", category: "Hearts" },
  { char: "💘", keywords: "cupid heart", category: "Hearts" },
  { char: "💔", keywords: "broken heart", category: "Hearts" },
  { char: "❣️", keywords: "heart exclamation", category: "Hearts" },
  { char: "💯", keywords: "hundred perfect", category: "Hearts" },
  { char: "👍", keywords: "thumbs up yes good ok", category: "Hands" },
  { char: "👎", keywords: "thumbs down no", category: "Hands" },
  { char: "👋", keywords: "wave hello hi bye", category: "Hands" },
  { char: "🙏", keywords: "please thanks pray namaste", category: "Hands" },
  { char: "👏", keywords: "clap applause congrats", category: "Hands" },
  { char: "🙌", keywords: "yay celebrate hands", category: "Hands" },
  { char: "🤝", keywords: "handshake deal agree", category: "Hands" },
  { char: "✌️", keywords: "peace victory", category: "Hands" },
  { char: "🤞", keywords: "fingers crossed luck", category: "Hands" },
  { char: "🫶", keywords: "heart hands love", category: "Hands" },
  { char: "💪", keywords: "strong muscle gym", category: "Hands" },
  { char: "👌", keywords: "ok perfect", category: "Hands" },
  { char: "🫡", keywords: "salute yes sir", category: "Hands" },
  { char: "🤙", keywords: "call me shaka", category: "Hands" },
  { char: "👀", keywords: "eyes look watch", category: "Hands" },
  { char: "🫶", keywords: "love hands", category: "Hands" },
  { char: "🔥", keywords: "fire lit hot", category: "Vibes" },
  { char: "✨", keywords: "sparkle magic shine", category: "Vibes" },
  { char: "🎉", keywords: "party popper confetti", category: "Vibes" },
  { char: "🎊", keywords: "confetti celebrate", category: "Vibes" },
  { char: "🎈", keywords: "balloon birthday", category: "Vibes" },
  { char: "🎁", keywords: "gift present", category: "Vibes" },
  { char: "🎂", keywords: "cake birthday", category: "Vibes" },
  { char: "🚀", keywords: "rocket launch fast", category: "Vibes" },
  { char: "⚡", keywords: "lightning fast energy", category: "Vibes" },
  { char: "🌟", keywords: "star glow", category: "Vibes" },
  { char: "🌈", keywords: "rainbow", category: "Vibes" },
  { char: "☀️", keywords: "sun morning", category: "Vibes" },
  { char: "🌙", keywords: "moon night", category: "Vibes" },
  { char: "☕", keywords: "coffee morning drink", category: "Vibes" },
  { char: "🍕", keywords: "pizza food", category: "Vibes" },
  { char: "🍔", keywords: "burger food", category: "Vibes" },
  { char: "🍿", keywords: "popcorn movie", category: "Vibes" },
  { char: "🎵", keywords: "music song", category: "Vibes" },
  { char: "🎮", keywords: "game gaming play", category: "Vibes" },
  { char: "🏆", keywords: "trophy win champion", category: "Vibes" },
  { char: "✅", keywords: "check done yes", category: "Vibes" },
  { char: "❌", keywords: "cross no wrong", category: "Vibes" },
  { char: "💬", keywords: "chat message", category: "Vibes" },
  { char: "📌", keywords: "pin note", category: "Vibes" },
];

export const STICKER_ITEMS: StickerItem[] = [
  { id: "hi", label: "HI THERE!", emoji: "👋", bg: "#eef1ff", accent: "#5265d6", keywords: "hi hello wave hey" },
  { id: "love", label: "MUCH LOVE", emoji: "💖", bg: "#fff0f4", accent: "#d94f7a", keywords: "love heart cute" },
  { id: "lol", label: "HAHA LOL", emoji: "🤣", bg: "#fff8e6", accent: "#d98218", keywords: "laugh funny haha lol" },
  { id: "thanks", label: "THANK YOU", emoji: "🙏", bg: "#edfaf3", accent: "#2c8a5f", keywords: "thanks thank you grateful" },
  { id: "yes", label: "YES!!", emoji: "🙌", bg: "#eef9ff", accent: "#2378b5", keywords: "yes agree awesome yay" },
  { id: "cool", label: "SO COOL", emoji: "😎", bg: "#f1f0ff", accent: "#5b52d6", keywords: "cool swag nice" },
  { id: "party", label: "PARTY TIME", emoji: "🥳", bg: "#fff1f2", accent: "#e11d48", keywords: "party celebrate birthday" },
  { id: "omw", label: "ON MY WAY", emoji: "🚀", bg: "#edf2ff", accent: "#4338ca", keywords: "omw coming fast rocket" },
  { id: "gg", label: "NICE ONE!", emoji: "🏆", bg: "#fef9e7", accent: "#b7791f", keywords: "gg win congrats nice" },
  { id: "fire", label: "PURE FIRE", emoji: "🔥", bg: "#fff2eb", accent: "#d9480f", keywords: "fire lit amazing hot" },
  { id: "sleepy", label: "GOOD NIGHT", emoji: "🌙", bg: "#eef0f7", accent: "#3b4269", keywords: "sleep night bye tired" },
  { id: "wow", label: "MIND BLOWN", emoji: "🤯", bg: "#f5eeff", accent: "#7c3aed", keywords: "wow shock mind blown" },
];

export const GIF_ITEMS: GifItem[] = [
  { id: "wave", label: "HEY! 👋", emoji: "👋", from: "#667eea", to: "#764ba2", animation: "wiggle", keywords: "hi hello wave hey" },
  { id: "party", label: "WOOHOO!", emoji: "🎉", from: "#ff6b6b", to: "#feca57", animation: "bounce", keywords: "party celebrate yay woo" },
  { id: "heart", label: "SENDING LOVE", emoji: "❤️", from: "#f43f5e", to: "#ec4899", animation: "pulse", keywords: "love heart kiss adore" },
  { id: "laugh", label: "CAN'T STOP", emoji: "😂", from: "#f59e0b", to: "#ef4444", animation: "wiggle", keywords: "laugh lol haha funny" },
  { id: "thumbs", label: "AWESOME!", emoji: "👍", from: "#10b981", to: "#0ea5e9", animation: "pop", keywords: "ok yes good thumbs up" },
  { id: "fire", label: "ON FIRE!", emoji: "🔥", from: "#f97316", to: "#dc2626", animation: "pulse", keywords: "fire lit hot awesome" },
  { id: "sparkle", label: "MAGIC VIBES", emoji: "✨", from: "#6366f1", to: "#a855f7", animation: "float", keywords: "sparkle vibes magic shine" },
  { id: "cheers", label: "CHEERS!", emoji: "🥳", from: "#14b8a6", to: "#6366f1", animation: "bounce", keywords: "cheers congrats celebrate" },
  { id: "mindblown", label: "WHOA!!", emoji: "🤯", from: "#8b5cf6", to: "#ec4899", animation: "pop", keywords: "whoa wow mind blown omg" },
  { id: "night", label: "SWEET DREAMS", emoji: "🌙", from: "#1e293b", to: "#4f46e5", animation: "float", keywords: "good night sleep moon" },
];

export const STICKER_MAP = new Map(STICKER_ITEMS.map((item) => [item.id, item]));
export const GIF_MAP = new Map(GIF_ITEMS.map((item) => [item.id, item]));

export function formatStickerToken(id: string) {
  return `[[sticker:${id}]]`;
}

export function formatGifToken(id: string) {
  return `[[gif:${id}]]`;
}

export function parseMediaToken(body: string):
  | { kind: "sticker"; item: StickerItem }
  | { kind: "gif"; item: GifItem }
  | null {
  const trimmed = body.trim();
  const stickerMatch = /^\[\[sticker:([a-z0-9_-]+)\]\]$/i.exec(trimmed);
  if (stickerMatch) {
    const item = STICKER_MAP.get(stickerMatch[1].toLowerCase());
    if (item) return { kind: "sticker", item };
  }
  const gifMatch = /^\[\[gif:([a-z0-9_-]+)\]\]$/i.exec(trimmed);
  if (gifMatch) {
    const item = GIF_MAP.get(gifMatch[1].toLowerCase());
    if (item) return { kind: "gif", item };
  }
  return null;
}

export function getMediaPreviewLabel(body: string | null | undefined) {
  if (!body) return "";
  const parsed = parseMediaToken(body);
  if (!parsed) return body;
  if (parsed.kind === "sticker") return `${parsed.item.emoji} Sticker`;
  return `${parsed.item.emoji} GIF`;
}

export function loadMediaUsage(): UsageMap {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object") return {};
    return parsed as UsageMap;
  } catch {
    return {};
  }
}

export function saveMediaUsage(usage: UsageMap) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(usage));
  } catch {
    // Ignore storage quota / privacy errors
  }
}

export function recordMediaUsage(current: UsageMap, kind: MediaKind, id: string): UsageMap {
  const key = `${kind}:${id}`;
  const prev = current[key];
  const next: UsageMap = {
    ...current,
    [key]: {
      count: (prev?.count ?? 0) + 1,
      lastUsed: Date.now(),
    },
  };
  saveMediaUsage(next);
  return next;
}

export function sortByUsage<T>(
  items: T[],
  usage: UsageMap,
  kind: MediaKind,
  getId: (item: T) => string,
) {
  return [...items].sort((a, b) => {
    const ua = usage[`${kind}:${getId(a)}`];
    const ub = usage[`${kind}:${getId(b)}`];
    const countDiff = (ub?.count ?? 0) - (ua?.count ?? 0);
    if (countDiff !== 0) return countDiff;
    return (ub?.lastUsed ?? 0) - (ua?.lastUsed ?? 0);
  });
}

export function getFrequentItems<T>(
  items: T[],
  usage: UsageMap,
  kind: MediaKind,
  getId: (item: T) => string,
  max = 8,
) {
  return items
    .filter((item) => Boolean(usage[`${kind}:${getId(item)}`]?.count))
    .sort((a, b) => {
      const ua = usage[`${kind}:${getId(a)}`];
      const ub = usage[`${kind}:${getId(b)}`];
      // Primary: most used; secondary: most recently used
      const countDiff = (ub?.count ?? 0) - (ua?.count ?? 0);
      if (countDiff !== 0) return countDiff;
      return (ub?.lastUsed ?? 0) - (ua?.lastUsed ?? 0);
    })
    .slice(0, max);
}
