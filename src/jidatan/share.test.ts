import { describe, expect, it, vi } from 'vitest';
import { newDeck } from '../core/deck/edit';
import type { Card, Deck } from '../core/deck/types';
import type { Credit } from '../core/media/types';
import { fromBase64Url, toBase64Url } from '../core/share/base64url';
import { crc32 } from '../core/share/crc32';
import { LINK_DATA_MAX, LINK_LONG, SHARED_JSON_MAX, findLinkData, linkFragment, packLink, unpackLink } from '../core/share/link';
import { decodeShared, encodeShared, type SharedDeck } from '../core/share/shared';
import { deepFreeze } from '../core/test-support';
import { makeLink, readLink, type LinkDeps } from './share';

const BASE = 'https://x.test/jidatan/';
const COMMONS = 'https://commons.wikimedia.org/wiki/File:';

const deckOf = (cards: readonly Card[]): Deck => deepFreeze({ ...newDeck('deck:a', 'jajan', 'peragain', 1), cards });
const creditOf = (source: string): Credit => ({ title: 'x', author: 'y', license: 'CC0', source });

async function through(bytes: Uint8Array, by: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const stream = new Blob([bytes.slice()]).stream().pipeThrough(by);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
const deflate = (bytes: Uint8Array) => through(bytes, new CompressionStream('deflate-raw'));
const inflate = (bytes: Uint8Array) => through(bytes, new DecompressionStream('deflate-raw'));

/** `credits` are those of the stored pictures, by media id. */
function setUp(credits: Record<string, Credit> = {}) {
  return {
    deflate: vi.fn<LinkDeps['deflate']>(deflate),
    inflate: vi.fn<LinkDeps['inflate']>(inflate),
    credit: vi.fn<LinkDeps['credit']>(async (mediaId) => credits[mediaId] ?? null),
  };
}

async function urlOf(deck: Deck, deps: LinkDeps, base = BASE): Promise<string> {
  const made = await makeLink(deck, base, deps);
  if (!made.ok) throw new Error(made.reason);
  return made.url;
}

/** The deck a link holds, read the way a receiver does. */
async function open(url: string): Promise<SharedDeck | null> {
  const found = findLinkData(url);
  const packed = found.ok ? fromBase64Url(found.data) : null;
  const parts = packed && unpackLink(packed);
  if (!parts) throw new Error('no link');
  const json = await inflate(parts.deflated);
  expect(crc32(json)).toBe(parts.crc);
  return decodeShared(new TextDecoder().decode(json));
}

describe('makeLink', () => {
  it('says how many cards stay behind because each text goes in once', async () => {
    const cards = ['cilok', 'Monas', 'monas'].map((text, i) => ({ id: `${i}`, text, author: `pemain ${i}` }));
    const made = await makeLink(deckOf(cards), BASE, setUp());
    expect(made).toMatchObject({ ok: true, merged: 1 });
    expect((await open(made.ok ? made.url : ''))?.cards).toEqual([{ text: 'cilok' }, { text: 'Monas' }]);
  });

  it('puts the whole deck behind the address of the page', async () => {
    const made = await makeLink(
      deckOf([
        { id: 'a', text: 'cilok', author: 'Budi' },
        { id: 'b', text: 'kue éclair 🍰' },
      ]),
      BASE,
      setUp(),
    );
    if (!made.ok) throw new Error(made.reason);
    expect(made).toEqual({ ok: true, url: made.url, left: 0, merged: 0, long: false });
    expect(made.url.startsWith(`${BASE}#d=`)).toBe(true);
    expect(made.url.endsWith('0')).toBe(true);
    expect(await open(made.url)).toEqual({
      name: 'jajan',
      style: 'peragain',
      cards: [{ text: 'cilok' }, { text: 'kue éclair 🍰' }],
    });
  });

  it('names the Commons file of a Wikipedia picture, and asks for the credit of each picture once', async () => {
    const deps = setUp({ m1: creditOf(`${COMMONS}Rendang_daging.jpg`) });
    const url = await urlOf(
      deckOf([
        { id: 'a', text: 'rendang', media: { kind: 'wiki', mediaId: 'm1' } },
        { id: 'b', text: 'daging', media: { kind: 'wiki', mediaId: 'm1' } },
      ]),
      deps,
    );
    expect(deps.credit.mock.calls).toEqual([['m1']]);
    const media = { kind: 'wiki', file: 'Rendang daging.jpg' };
    expect((await open(url))?.cards).toEqual([
      { text: 'rendang', media },
      { text: 'daging', media },
    ]);
  });

  it('asks for one credit after another, since each comes with its whole picture', async () => {
    const deps = setUp();
    let asking = 0;
    let most = 0;
    deps.credit.mockImplementation(async (mediaId) => {
      most = Math.max(most, (asking += 1));
      await new Promise((resolve) => setImmediate(resolve));
      asking -= 1;
      return creditOf(`${COMMONS}${mediaId}.jpg`);
    });
    const cards = ['m1', 'm2', 'm3'].map((mediaId): Card => ({ id: mediaId, text: mediaId, media: { kind: 'wiki', mediaId } }));
    expect(await makeLink(deckOf(cards), BASE, deps)).toMatchObject({ ok: true, left: 0 });
    expect(deps.credit.mock.calls).toEqual([['m1'], ['m2'], ['m3']]);
    expect(most).toBe(1);
  });

  it('leaves a photo behind and counts it, without asking for a credit', async () => {
    const deps = setUp();
    const made = await makeLink(deckOf([{ id: 'a', text: 'kucing', media: { kind: 'photo', mediaId: 'm1' } }]), BASE, deps);
    expect(made).toMatchObject({ ok: true, left: 1 });
    expect(deps.credit).not.toHaveBeenCalled();
  });

  it('leaves a Wikipedia picture behind when its credit is gone or names no Commons file', async () => {
    const deps = setUp({ m2: creditOf('https://id.wikipedia.org/wiki/File:Rendang.jpg') });
    const made = await makeLink(
      deckOf([
        { id: 'a', text: 'rendang', media: { kind: 'wiki', mediaId: 'm1' } },
        { id: 'b', text: 'cilok', media: { kind: 'wiki', mediaId: 'm2' } },
      ]),
      BASE,
      deps,
    );
    expect(made).toMatchObject({ ok: true, left: 2 });
  });

  it('refuses a deck that does not fit in a link', async () => {
    // Characters without a pattern, the same ones on every run.
    let state = 1;
    const next = () => {
      state = (state * 48271) % 2147483647;
      return String.fromCodePoint(0x4e00 + (state % 20000));
    };
    const cards = Array.from({ length: 300 }, (_, i) => ({ id: `c${i}`, text: Array.from({ length: 60 }, next).join('') }));
    expect(await makeLink(deckOf(cards), BASE, setUp())).toEqual({ ok: false, reason: 'too-long' });
  });

  it('answers that it failed when the browser cannot compress', async () => {
    const deps = setUp();
    deps.deflate.mockRejectedValue(new TypeError('deflate-raw'));
    expect(await makeLink(deckOf([{ id: 'a', text: 'cilok' }]), BASE, deps)).toEqual({ ok: false, reason: 'failed' });
  });

  it('calls a link long from LINK_LONG characters, the address of the page included', async () => {
    const deck = deckOf([{ id: 'a', text: 'cilok' }]);
    const rest = (await urlOf(deck, setUp(), '')).length;
    const lengthened = (length: number) => makeLink(deck, 'x'.repeat(length - rest), setUp());
    const [short, long] = [await lengthened(LINK_LONG - 1), await lengthened(LINK_LONG)];
    expect(short.ok && short.url.length).toBe(999);
    expect(short).toMatchObject({ long: false });
    expect(long.ok && long.url.length).toBe(1000);
    expect(long).toMatchObject({ long: true });
  });
});

describe('a link of a deck with invisible characters', () => {
  it('fails when no card shows anything, as for a deck without cards', async () => {
    const failed = { ok: false, reason: 'failed' };
    expect(await makeLink(deckOf([{ id: 'a', text: '\u202e' }]), BASE, setUp())).toEqual(failed);
    expect(await makeLink(deckOf([]), BASE, setUp())).toEqual(failed);
  });
  it('brings families and flags over as they are', async () => {
    const texts = ['\u{1F468}\u200d\u{1F469}\u200d\u{1F467}', '\u{1F3F3}\ufe0f\u200d\u{1F308}', '\u{1F1EE}\u{1F1E9}'];
    const url = await urlOf(deckOf(texts.map((text, i) => ({ id: `${i}`, text }))), setUp());
    expect(await readLink(url, setUp())).toMatchObject({ ok: true, shared: { cards: texts.map((text) => ({ text })) } });
  });
});

describe('readLink', () => {
  const BROKEN = { ok: false, reason: 'broken' };
  const SHARED: SharedDeck = {
    name: 'jajan',
    style: 'peragain',
    cards: [
      { text: 'cilok' },
      { text: 'kue éclair 🍰', media: { kind: 'gif', provider: 'klipy', id: '3891409803962142' } },
      { text: 'rendang', media: { kind: 'wiki', file: 'Rendang Padang.jpg' } },
    ],
  };
  const bytesOf = (text: string) => new TextEncoder().encode(text);

  /** What stands between the marks of a link that holds `json`, which need not be a deck. */
  const dataOf = async (json: Uint8Array) => toBase64Url(packLink(json, await deflate(json)));
  const sharedData = (shared = SHARED) => dataOf(bytesOf(encodeShared(shared)));
  const read = (text: string, deps: LinkDeps = readable()) => readLink(text, deps);

  /** As in the browser: null for what is not a whole stream. */
  function readable() {
    const deps = setUp();
    deps.inflate.mockImplementation((bytes) => inflate(bytes).catch(() => null));
    return deps;
  }

  it('reads back what makeLink put in, and lets it inflate to no more than SHARED_JSON_MAX', async () => {
    const deps = readable();
    const url = await urlOf(deckOf([{ id: 'a', text: 'cilok', author: 'Budi' }, { id: 'b', text: 'kuda' }]), deps);
    const shared = { name: 'jajan', style: 'peragain', cards: [{ text: 'cilok' }, { text: 'kuda' }] };
    expect(await readLink(url, deps)).toEqual({ ok: true, shared });
    expect(deps.inflate.mock.calls.map(([, max]) => max)).toEqual([SHARED_JSON_MAX]);
  });

  it('opens a link that was sent while some invisible characters still told texts apart', async () => {
    const json = '{"n":"\u202e","c":["Monas",["\u2068Monas\u2069","k:123"],"\u202e"],"s":"p"}';
    const media = { kind: 'gif', provider: 'klipy', id: '123' };
    expect(await read(linkFragment(await dataOf(bytesOf(json))))).toEqual({
      ok: true,
      shared: { name: '\u202e', style: 'peragain', cards: [{ text: 'Monas' }, { text: '\u2068Monas\u2069', media }, { text: '\u202e' }] },
    });
  });

  it('finds the link in a message', async () => {
    const text = `coba nih ${BASE}${linkFragment(await sharedData())} seru`;
    expect(await read(text)).toEqual({ ok: true, shared: SHARED });
  });

  it('refuses a link with one other character in it', async () => {
    const data = await sharedData();
    for (let i = 0; i < 10; i++) {
      const at = Math.floor((i * data.length) / 10);
      const changed = data.slice(0, at) + (data[at] === 'A' ? 'B' : 'A') + data.slice(at + 1);
      expect(await read(linkFragment(changed)), `character ${at}`).toEqual(BROKEN);
    }
  });

  it.each([1, 2, 20])('refuses a link that lost %i characters', async (lost) => {
    const data = await sharedData();
    expect(await read(linkFragment(data.slice(0, -lost)))).toEqual(BROKEN);
    expect(await read(linkFragment(data).slice(0, -lost))).toEqual(BROKEN);
  });

  it('refuses a link that was cut right after a 0 in its data, which looks like the end mark', async () => {
    let cuts = 0;
    for (let n = 0; n < 20; n++) {
      const whole = linkFragment(await sharedData({ ...SHARED, name: `jajan ${n}` }));
      const start = '#d=1'.length;
      for (let at = whole.indexOf('0', start + 1); at !== -1 && at < whole.length - 1; at = whole.indexOf('0', at + 1)) {
        const cut = whole.slice(0, at + 1);
        expect(findLinkData(cut).ok).toBe(true);
        expect(await read(cut), cut).toEqual(BROKEN);
        cuts += 1;
      }
    }
    expect(cuts).toBeGreaterThan(10);
  });

  it('refuses bytes that are no link', async () => {
    const random = Uint8Array.from({ length: 60 }, (_, i) => (i * 167 + 91) % 256);
    expect(await read(linkFragment(toBase64Url(random)))).toEqual(BROKEN);
    expect(await read(linkFragment(toBase64Url(random.slice(0, 4))))).toEqual(BROKEN); // the CRC and nothing after it
  });

  it('refuses a stream that inflates to too much, or makes the browser throw', async () => {
    const link = linkFragment(await sharedData());
    const deps = readable();
    deps.inflate.mockResolvedValue(null);
    expect(await read(link, deps)).toEqual(BROKEN);
    deps.inflate.mockRejectedValue(new TypeError('deflate-raw'));
    expect(await read(link, deps)).toEqual(BROKEN);
  });

  it('refuses a whole stream whose CRC-32 is of something else', async () => {
    const deflated = await deflate(bytesOf(encodeShared(SHARED)));
    expect(await read(linkFragment(toBase64Url(packLink(bytesOf('{}'), deflated))))).toEqual(BROKEN);
  });

  it.each([
    ['is no deck', bytesOf('{"n":"jajan","c":[]}')],
    ['has a mark for the byte order in front', bytesOf(`\uFEFF${encodeShared(SHARED)}`)],
    // C3 is the first half of a character.
    ['is not UTF-8', Uint8Array.from([...bytesOf('{"n":"'), 0xc3, ...bytesOf('","c":["cilok"]}')])],
  ])('refuses a sound link whose text %s', async (_, json) => {
    expect(await read(linkFragment(await dataOf(json)))).toEqual(BROKEN);
  });

  it('tells apart no link, a newer one and one that is too long, without inflating anything', async () => {
    const deps = readable();
    expect(await read('coba nih https://x.test/jidatan/', deps)).toEqual({ ok: false, reason: 'none' });
    expect(await read('#d=2abc0', deps)).toEqual({ ok: false, reason: 'version' });
    expect(await read(linkFragment('A'.repeat(LINK_DATA_MAX + 1)), deps)).toEqual({ ok: false, reason: 'too-long' });
    expect(deps.inflate).not.toHaveBeenCalled();
  });
});
