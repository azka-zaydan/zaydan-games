import { expect, it } from 'vitest';
import { crc32 } from './crc32';

const utf8 = (text: string) => new TextEncoder().encode(text);

it('gives the published check value', () => {
  expect(crc32(utf8('123456789'))).toBe(0xcbf43926);
});
it('gives 0 for no bytes', () => {
  expect(crc32(new Uint8Array())).toBe(0);
});
it('is never negative', () => {
  expect(crc32(utf8('a'))).toBe(0xe8b7be43);
});
