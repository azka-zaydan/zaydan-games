import { textLength } from '../deck/validate';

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
  if (typeof title !== 'string' || typeof license !== 'string' || !isHttps(source)) return null;
  const credit: Credit = {
    title: cut(title.trim()),
    author: typeof author === 'string' ? cut(author.trim()) : '',
    license: cut(license.trim()),
    source: cut(source),
  };
  if (credit.title === '' || credit.license === '') return null;
  if (isHttps(licenseUrl)) credit.licenseUrl = cut(licenseUrl);
  return credit;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isPhotoType(value: unknown): value is MediaRecord['type'] {
  return PHOTO_TYPES.some((type) => type === value);
}

function isSide(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0;
}

/** Links from outside are used only over https, never as `javascript:` or the like. */
function isHttps(value: unknown): value is string {
  return typeof value === 'string' && value.startsWith('https://');
}

/** At most `CREDIT_TEXT_MAX` code points. */
function cut(text: string): string {
  return textLength(text) > CREDIT_TEXT_MAX ? [...text].slice(0, CREDIT_TEXT_MAX).join('') : text;
}
