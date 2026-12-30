import { describe, expect, it } from 'vitest';
import { deepFreeze } from '../test-support';
import { CREDIT_URL_MAX, sanitizeCredit, sanitizeMediaRecord } from './types';

const credit = {
  title: 'Rendang',
  author: 'Ani',
  license: 'CC BY-SA 4.0',
  licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/',
  source: 'https://commons.wikimedia.org/wiki/File:Rendang.jpg',
};
const record = { id: 'm', bytes: new ArrayBuffer(3), type: 'image/jpeg', width: 4, height: 3, createdAt: 5 };
const readRecord = (over: Record<string, unknown>) => sanitizeMediaRecord(deepFreeze({ ...record, ...over }));
const readCredit = (over: Record<string, unknown>) => sanitizeCredit(deepFreeze({ ...credit, ...over }));
/** An https link of `length` characters. */
const urlOf = (length: number) => `https://${'a'.repeat(length - 'https://'.length)}`;

describe('sanitizeMediaRecord', () => {
  it('gives back a new record with only the known fields', () => {
    const result = readRecord({ credit, evil: 1 });
    expect(result).toStrictEqual({ ...record, credit });
    expect(result?.credit).not.toBe(credit);
  });
  it.each(['image/jpeg', 'image/png', 'image/webp'])('keeps the type %s', (type) => {
    expect(readRecord({ type })?.type).toBe(type);
  });
  it.each<[string, Record<string, unknown>]>([
    ['an empty id', { id: '' }],
    ['a number id', { id: 1 }],
    ['a Blob in bytes', { bytes: new Blob(['x']) }],
    ['a zero-length buffer', { bytes: new ArrayBuffer(0) }],
    ['a string in bytes', { bytes: 'abc' }],
    ['a type of image/gif', { type: 'image/gif' }],
    ['a zero width', { width: 0 }],
    ['a fractional height', { height: 1.5 }],
    ['a negative height', { height: -1 }],
    ['a string width', { width: '4' }],
  ])('drops %s', (_, over) => {
    expect(readRecord(over)).toBeNull();
  });
  it('drops what is not an object', () => {
    for (const value of [null, undefined, 'x', 1]) expect(sanitizeMediaRecord(value)).toBeNull();
  });
  it('turns a time that is not a finite number into 0', () => {
    for (const createdAt of [undefined, '5', Number.NaN, Infinity]) {
      expect(readRecord({ createdAt })?.createdAt).toBe(0);
    }
  });
  it('keeps a record whose credit is junk, without the credit', () => {
    for (const junk of ['x', null, {}, { ...credit, source: 'http://x' }]) {
      expect(readRecord({ credit: junk })).toStrictEqual(record);
    }
  });
});

describe('sanitizeCredit', () => {
  it('gives back a new credit with only the known fields', () => {
    const result = readCredit({ evil: 1 });
    expect(result).toStrictEqual(credit);
    expect(result).not.toBe(credit);
  });
  it('drops what is not an object', () => {
    for (const value of [null, undefined, 'x']) expect(sanitizeCredit(value)).toBeNull();
  });
  it('needs a title and a license that are not empty after trimming', () => {
    for (const over of [{ title: '  ' }, { title: 1 }, { license: '' }, { license: undefined }]) {
      expect(readCredit(over)).toBeNull();
    }
    expect(readCredit({ title: ' Rendang ', license: ' CC0 ' })).toMatchObject({ title: 'Rendang', license: 'CC0' });
  });
  it('needs a source that starts with https://', () => {
    for (const source of ['http://x', 'javascript:alert(1)', '//x', '', undefined]) {
      expect(readCredit({ source })).toBeNull();
    }
  });
  it('keeps a license link only when it starts with https://', () => {
    for (const licenseUrl of ['http://x', 'javascript:alert(1)', 5, undefined]) {
      expect(readCredit({ licenseUrl })).not.toHaveProperty('licenseUrl');
    }
  });
  it('takes a missing author as none', () => {
    for (const author of [undefined, 7, '  ']) expect(readCredit({ author })?.author).toBe('');
  });
  it('makes every run of whitespace in the three texts one space', () => {
    const spaced = ' satu\n  dua \t tiga ';
    expect(readCredit({ title: spaced, author: spaced, license: spaced })).toMatchObject({
      title: 'satu dua tiga',
      author: 'satu dua tiga',
      license: 'satu dua tiga',
    });
  });
  it('treats a title or license made of invisible characters as empty', () => {
    for (const blank of ['\u200B', '\u00AD', '\u2060\u200D']) {
      expect(readCredit({ title: blank })).toBeNull();
      expect(readCredit({ license: blank })).toBeNull();
    }
  });
  it('takes an author made of invisible characters as none', () => {
    expect(readCredit({ author: '\u00AD' })?.author).toBe('');
  });
  it('removes control characters from the texts', () => {
    expect(readCredit({ title: 'Ren\u0000dang' })?.title).toBe('Rendang');
  });
  it('leaves no space at the end of a cut text, so sanitizing twice changes nothing', () => {
    const once = readCredit({ title: `${'a'.repeat(199)} bcd` });
    expect(once?.title).toBe('a'.repeat(199));
    expect(sanitizeCredit(once)).toStrictEqual(once);
  });
  it('cuts the three texts to 200 characters, counting code points', () => {
    const long = '😀'.repeat(201);
    expect(readCredit({ title: long, author: long, license: long })).toStrictEqual({
      ...credit,
      title: '😀'.repeat(200),
      author: '😀'.repeat(200),
      license: '😀'.repeat(200),
    });
  });
  it('cuts after the whitespace is collapsed and trimmed', () => {
    const title = `  ${'a'.repeat(100)}\n\n\n${'b'.repeat(100)}`;
    expect(readCredit({ title })?.title).toBe(`${'a'.repeat(100)} ${'b'.repeat(99)}`);
  });
  it('never cuts or trims a link', () => {
    for (const url of [urlOf(300), urlOf(CREDIT_URL_MAX), 'https://x/a%20b \n ']) {
      expect(readCredit({ source: url, licenseUrl: url })).toMatchObject({ source: url, licenseUrl: url });
    }
  });
  it('gives null for a source that is too long', () => {
    expect(CREDIT_URL_MAX).toBe(2048);
    expect(readCredit({ source: urlOf(2049) })).toBeNull();
  });
  it('drops a license link that is too long and keeps the credit', () => {
    const { licenseUrl: _, ...rest } = credit;
    expect(readCredit({ licenseUrl: urlOf(2049) })).toStrictEqual(rest);
  });
});
