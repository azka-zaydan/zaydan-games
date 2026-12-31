import { describe, expect, it } from 'vitest';
import { LINK_DATA_MAX, findFragment, findLinkData, linkFragment, packLink, unpackLink } from './link';

describe('linkFragment', () => {
  it('puts the version in front and ends with a mark that chat apps do not cut off', () => {
    expect(linkFragment('ab_')).toBe('#d=1ab_0');
  });
});

describe('findFragment', () => {
  it('takes the link of any version out of the text around it', () => {
    expect(findFragment('nih https://x.test/jidatan/#d=2abc0 cobain')).toBe('#d=2abc0');
    expect(findFragment('#d=1AbC-_0')).toBe('#d=1AbC-_0');
  });
  it('finds none where there is none', () => {
    expect(findFragment('https://x.test/jidatan/#decks')).toBeNull();
    expect(findFragment('#d=')).toBeNull();
  });
});

describe('findLinkData', () => {
  it.each([
    ['a whole link', 'https://x.test/jidatan/#d=1AbC-_0', 'AbC-_'],
    ['a message with a link in it', 'nih deck gua https://x.test/jidatan/#d=1AbC0 cobain', 'AbC'],
    ['a bare fragment', '#d=1AbC0', 'AbC'],
    ['data that starts with the version and ends in the end mark', '#d=11Ab00', '1Ab0'],
  ])('finds the data in %s', (_, text, data) => {
    expect(findLinkData(text)).toEqual({ ok: true, data });
  });
  it.each(['', 'https://x.test/jidatan/', 'd=1AbC0', '#d=', '#d= 1AbC0'])('finds none in %j', (text) => {
    expect(findLinkData(text)).toEqual({ ok: false, reason: 'none' });
  });
  it('tells a link of another version', () => {
    expect(findLinkData('https://x.test/jidatan/#d=2abc0')).toEqual({ ok: false, reason: 'version' });
    expect(findLinkData('#d=2abc')).toEqual({ ok: false, reason: 'version' });
    expect(findLinkData('#d=0abc0')).toEqual({ ok: false, reason: 'version' });
  });
  it.each(['#d=hello', '#d=_2abc0', '#d=-0'])('does not take %j for a link of another version', (text) => {
    expect(findLinkData(text)).toEqual({ ok: false, reason: 'broken' });
  });
  it.each(['_', '__', '-', '_-'])('leaves out %j right behind a link, which a message can put there', (mark) => {
    expect(findLinkData(`_https://x.test/jidatan/#d=1AbC-_0${mark}`)).toEqual({ ok: true, data: 'AbC-_' });
  });
  it.each([
    ['cut by one character', linkFragment('AbC').slice(0, -1)],
    ['cut right after the version', '#d=1'],
    ['with nothing between the version and the end mark', '#d=10'],
    ['with nothing between them and a mark of the message behind it', '#d=10_'],
    ['with a word right behind it', '#d=1AbC0cobain'],
  ])('tells a link %s', (_, text) => {
    expect(findLinkData(text)).toEqual({ ok: false, reason: 'broken' });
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
