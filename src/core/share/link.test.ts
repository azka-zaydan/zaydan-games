import { describe, expect, it } from 'vitest';
import { LINK_DATA_MAX, findLinkData, linkFragment, packLink, unpackLink } from './link';

describe('linkFragment', () => {
  it('ends with the version, never with a character that chat apps cut off', () => {
    expect(linkFragment('ab_')).toBe('#d=ab_1');
  });
});

describe('findLinkData', () => {
  it.each([
    ['a whole link', 'https://x.test/jidatan/#d=AbC-_1', 'AbC-_'],
    ['a message with a link in it', 'nih deck gua https://x.test/jidatan/#d=AbC1 cobain', 'AbC'],
    ['a bare fragment', '#d=AbC1', 'AbC'],
    ['data that ends in the version character', '#d=Ab11', 'Ab1'],
  ])('finds the data in %s', (_, text, data) => {
    expect(findLinkData(text)).toEqual({ ok: true, data });
  });
  it.each(['', 'https://x.test/jidatan/', 'd=AbC1', '#d=', '#d= AbC1', '#d=1'])('finds none in %j', (text) => {
    expect(findLinkData(text)).toEqual({ ok: false, reason: 'none' });
  });
  it('tells a link of another version', () => {
    expect(findLinkData('https://x.test/jidatan/#d=AbC2')).toEqual({ ok: false, reason: 'version' });
  });
  it('takes data up to the maximum length and no longer', () => {
    const longest = 'a'.repeat(LINK_DATA_MAX);
    expect(findLinkData(linkFragment(longest))).toEqual({ ok: true, data: longest });
    expect(findLinkData(linkFragment(`${longest}a`))).toEqual({ ok: false, reason: 'too-long' });
  });
});

describe('packLink and unpackLink', () => {
  it('puts the checksum of the JSON in front, most significant byte first', () => {
    const json = new TextEncoder().encode('123456789'); // CRC-32 0xCBF43926
    const packed = packLink(json, Uint8Array.of(7, 8));
    expect(packed).toEqual(Uint8Array.of(0xcb, 0xf4, 0x39, 0x26, 7, 8));
    expect(unpackLink(packed)).toEqual({ crc: 0xcbf43926, deflated: Uint8Array.of(7, 8) });
  });
  it('reads bytes that are a part of a larger buffer', () => {
    const part = Uint8Array.of(9, 9, 0, 0, 0, 1, 5).subarray(2);
    expect(unpackLink(part)).toEqual({ crc: 1, deflated: Uint8Array.of(5) });
  });
  it('gives null when nothing follows the checksum', () => {
    expect(unpackLink(new Uint8Array(4))).toBeNull();
    expect(unpackLink(new Uint8Array())).toBeNull();
  });
});
