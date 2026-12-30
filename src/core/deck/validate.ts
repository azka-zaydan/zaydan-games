export const CARD_TEXT_MAX = 60;
export const DECK_NAME_MAX = 40;
export const PLAYER_NAME_MAX = 20;

export type TextCheck = { ok: true; text: string } | { ok: false; reason: 'empty' | 'too-long' };

// Control characters, zero-width space and byte order mark. Some of these also match \s,
// so they are removed before whitespace is collapsed to avoid leaving a space behind.
const INVISIBLE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u200B\uFEFF]/g;

// Soft hyphen, zero-width joiners, direction marks and word joiner. Emoji and some scripts need
// them, so they stay in the text, but a text made of nothing else shows as blank.
const UNSEEN = /[\u00AD\u200C-\u200F\u2060]/g;

export function normalizeText(raw: string): string {
  return raw.replace(INVISIBLE, '').normalize('NFC').replace(/\s+/g, ' ').trim();
}

/** Whether a normalized text has nothing to show. */
export function isBlank(text: string): boolean {
  return text.replace(UNSEEN, '').trim() === '';
}

export function textLength(text: string): number {
  return [...text].length;
}

export function textKey(text: string): string {
  return normalizeText(text).toLowerCase();
}

export function checkCardText(raw: string): TextCheck {
  return checkText(raw, CARD_TEXT_MAX);
}

export function checkDeckName(raw: string): TextCheck {
  return checkText(raw, DECK_NAME_MAX);
}

export function checkPlayerName(raw: string): TextCheck {
  return checkText(raw, PLAYER_NAME_MAX);
}

function checkText(raw: string, max: number): TextCheck {
  const text = normalizeText(raw);
  if (isBlank(text)) return { ok: false, reason: 'empty' };
  if (textLength(text) > max) return { ok: false, reason: 'too-long' };
  return { ok: true, text };
}
