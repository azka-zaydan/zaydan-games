import { describe, expect, it, vi } from 'vitest';
import { newDeck } from '../core/deck/edit';
import type { Card, Deck } from '../core/deck/types';
import type { Credit } from '../core/media/types';
import { fromBase64Url } from '../core/share/base64url';
import { crc32 } from '../core/share/crc32';
import { LINK_LONG, findLinkData, unpackLink } from '../core/share/link';
import { decodeShared, type SharedDeck } from '../core/share/shared';
import { deepFreeze } from '../core/test-support';
import { makeLink, type LinkDeps } from './share';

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
    expect(made).toEqual({ ok: true, url: made.url, left: 0, long: false });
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
