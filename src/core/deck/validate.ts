export const CARD_TEXT_MAX = 60;
export const DECK_NAME_MAX = 40;
export const PLAYER_NAME_MAX = 20;

export type TextCheck = { ok: true; text: string } | { ok: false; reason: 'empty' | 'too-long' };

// Control characters, zero-width space and byte order mark. Some of these also match \s,
// so they are removed before whitespace is collapsed to avoid leaving a space behind.
const INVISIBLE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u200B\uFEFF]/g;

// Soft hyphen, zero-width joiners, what sets the direction of a text, word joiner and the invisible signs of
// formulas. Emoji and some scripts need them, so they stay in the text, but a text made of nothing else shows as
// blank, and two texts that differ in nothing else look the same.
const UNSEEN = /[\u00AD\u200C-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u206F]/g;

// What `textKey` takes out: the same, but for a joiner right after an emoji, with its variant or skin tone. That one
// makes another picture of the emoji around it.
const UNSEEN_OR_JOINED = /(\p{Extended_Pictographic}[\uFE0F\u{1F3FB}-\u{1F3FF}]?\u200D)|[\u00AD\u200C-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u206F]/gu;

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

/** The same for two texts that a player would take for the same. */
export function textKey(text: string): string {
  return plainKey(text.replace(UNSEEN_OR_JOINED, (_, joined?: string) => joined ?? ''));
}

/** As `textKey`, but an invisible character tells two texts apart. For what was made before `textKey` ignored those. */
export function plainKey(text: string): string {
  return normalizeText(text).toLowerCase();
}

/**
 * The normalized text; null when nothing is left of it or it is too long. For what was stored or sent before: one of
 * only invisible characters is kept, since not all of them were refused then, and the whole deck would be lost.
 */
export function earlierText(raw: string, max: number): string | null {
  const text = normalizeText(raw);
  return text === '' || textLength(text) > max ? null : text;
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
