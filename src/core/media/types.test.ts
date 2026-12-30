import { describe, expect, it } from 'vitest';
import { deepFreeze } from '../test-support';
import { sanitizeCredit, sanitizeMediaRecord } from './types';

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
  it('cuts every text to 200 characters, counting code points', () => {
    const long = '😀'.repeat(201);
    const url = `https://${'a'.repeat(300)}`;
    expect(readCredit({ title: long, author: long, license: long, licenseUrl: url, source: url })).toStrictEqual({
      title: '😀'.repeat(200),
      author: '😀'.repeat(200),
      license: '😀'.repeat(200),
      licenseUrl: url.slice(0, 200),
      source: url.slice(0, 200),
    });
  });
});
