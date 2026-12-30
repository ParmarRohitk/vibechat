export function countWords(body: string): number {
  const trimmed = body.trim();
  if (!trimmed) return 0;
  // Sticker / GIF tokens are media, not words
  if (/^\[\[(?:sticker|gif):[a-z0-9_-]+\]\]$/i.test(trimmed)) return 0;
  const parts = trimmed.split(/\s+/).filter(Boolean);
  return parts.length;
}
