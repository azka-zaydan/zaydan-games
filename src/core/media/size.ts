export const PHOTO_MAX_SIDE = 1280;
export const PHOTO_MAX_PIXELS = 100_000_000;

/** The size that fits inside `max` on its long side, never larger than the source, each side at least 1. */
export function fitWithin(width: number, height: number, max: number): { width: number; height: number } {
  const scale = Math.min(1, max / Math.max(width, height));
  const side = (length: number) => Math.max(1, Math.round(length * scale));
  return { width: side(width), height: side(height) };
}
