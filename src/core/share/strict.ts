// What reading a deck from a link and from a file have in common. Both were written by a stranger, so lengths are
// looked at before anything goes through a whole string: normalizing a very long one would freeze the page.
import type { TextCheck } from '../deck/validate';

/** The start of the address of a file's page at Commons; the file's name follows. */
export const FILE_PAGE = 'https://commons.wikimedia.org/wiki/File:';

const LONE_SURROGATE = /\p{Surrogate}/u; // with the u flag a whole pair is one character, which this does not match

/** What `json` holds; null when it is not JSON. */
export function parse(json: string): unknown {
  try {
    return JSON.parse(json);
  } catch {
    return null;
  }
}

/** Whether `value` is a string of at most `units` UTF-16 units. */
export function isShort(value: unknown, units: number): value is string {
  return typeof value === 'string' && value.length <= units;
}

/** Whether `text` has half of a surrogate pair, which is no character and does not survive being written as UTF-8. */
export function hasLoneSurrogate(text: string): boolean {
  return LONE_SURROGATE.test(text);
}

/** `text` with each half of a surrogate pair that stands alone turned into U+FFFD, the replacement character. */
export function wellFormed(text: string): string {
  return text.replace(/\p{Surrogate}/gu, '\uFFFD');
}

/** Whether `value` is a text of at most `max` characters that passes `check` and is already in the form it gives back. */
export function isClean(value: unknown, max: number, check: (raw: string) => TextCheck): value is string {
  // A character takes at most two units.
  if (!isShort(value, 2 * max) || hasLoneSurrogate(value)) return false;
  const checked = check(value);
  return checked.ok && checked.text === value;
}
