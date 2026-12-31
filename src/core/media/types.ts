import { isBlank, normalizeText, textLength } from '../deck/validate';

/** Who made a stored picture and under which terms, so that it can be shown with it. */
export interface Credit {
  title: string; // the file's title, without "File:" and the extension
  author: string; // plain text; '' when the licence asks for none
  license: string; // e.g. "CC BY-SA 4.0"
  licenseUrl?: string; // https only
  source: string; // the file's page, https only
}

const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
const CREDIT_TEXT_MAX = 200;
/** A link is kept whole or not at all, since a cut one leads somewhere else. */
export const CREDIT_URL_MAX = 2048;

export interface MediaRecord {
  id: string;
  bytes: ArrayBuffer;
  type: (typeof PHOTO_TYPES)[number];
  width: number;
  height: number;
  createdAt: number;
  credit?: Credit;
}

/** A record as storage gave it back, cleaned; null when it cannot be one. */
export function sanitizeMediaRecord(value: unknown): MediaRecord | null {
  if (!isObject(value)) return null;
  const { id, bytes, type, width, height, createdAt, credit } = value;
  if (typeof id !== 'string' || id === '') return null;
  if (!(bytes instanceof ArrayBuffer) || bytes.byteLength === 0) return null;
  if (!isPhotoType(type) || !isSide(width) || !isSide(height)) return null;
  const record: MediaRecord = {
    id,
    bytes,
    type,
    width,
    height,
    createdAt: typeof createdAt === 'number' && Number.isFinite(createdAt) ? createdAt : 0,
  };
  // A bad credit costs the credit only; the picture stays.
  const cleanCredit = sanitizeCredit(credit);
  if (cleanCredit) record.credit = cleanCredit;
  return record;
}

export function sanitizeCredit(value: unknown): Credit | null {
  if (!isObject(value)) return null;
  const { title, author, license, licenseUrl, source } = value;
  if (typeof title !== 'string' || typeof license !== 'string' || !isCreditUrl(source)) return null;
  const credit: Credit = {
    title: cutText(title, CREDIT_TEXT_MAX),
    author: cutText(author, CREDIT_TEXT_MAX),
    license: cutText(license, CREDIT_TEXT_MAX),
    source,
  };
  if (credit.title === '' || credit.license === '') return null;
  if (isCreditUrl(licenseUrl)) credit.licenseUrl = licenseUrl;
  return credit;
}

export function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

export function isPhotoType(value: unknown): value is MediaRecord['type'] {
  return PHOTO_TYPES.some((type) => type === value);
}

export function isSide(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

/** Links from outside are used only over https, never as `javascript:` or the like. */
function isCreditUrl(value: unknown): value is string {
  return typeof value === 'string' && value.startsWith('https://') && textLength(value) <= CREDIT_URL_MAX;
}

/** One line of at most `max` code points; '' when there is nothing to show. */
export function cutText(raw: unknown, max: number): string {
  if (typeof raw !== 'string') return '';
  const text = [...normalizeText(raw)].slice(0, max).join('').trimEnd();
  return isBlank(text) ? '' : text;
}
