// Fetches the pictures of the built-in decks from Wikimedia Commons and writes the table that credits them.
// Run by hand with `pnpm photos`, never by the build. Set PHOTO_CONTACT to an address that Wikimedia can reach
// you at to be allowed more requests.
import { access, mkdir, readFile, readdir, unlink, writeFile } from 'node:fs/promises';
import { dirname, join, sep } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import sharp from 'sharp';
import { creditParts } from '../src/core/media/credit';
import { PRESET_FILE } from '../src/core/media/refs';
import { isObject, type Credit } from '../src/core/media/types';
import { infoUrl, parseInfo, type Candidate, type PageHit } from '../src/core/media/wiki';
import { t } from '../src/i18n/index';
import { PRESET_DECKS } from '../src/presets/decks';
import {
  fileFor,
  sanitizePhotoTable,
  shortHash,
  wantedPhotos,
  type PhotoEntry,
  type PhotoTable,
  type Wanted,
} from '../src/presets/photo-table';
import { plainText } from '../src/presets/plain-text';

const FILES_PER_REQUEST = 10;
const LONG_SIDE = 640;
const QUALITY = 80;
const RETRIES = 5;
const RETRY_MS = 10_000;
const DOWNLOAD_GAP_MS = 1000;

const contact = process.env.PHOTO_CONTACT;
const API_GAP_MS = contact ? 1000 : 7000;
const REQUEST: RequestInit = {
  headers: { 'User-Agent': `CardPictureScript/1.0${contact ? ` (${contact})` : ''}` },
  redirect: 'error', // so that no other host is reached than the ones the filter lets through
};

/** What stops the run; its lines are all there is to tell. */
class Refusal extends Error {}

interface Found extends Wanted {
  file: string;
  candidate: Candidate;
}

/** A picture that is ready to be written. */
interface Picture {
  file: string;
  bytes: Buffer;
  entry: PhotoEntry;
}

function readOptions() {
  // pnpm hands over the "--" that separates its own options from these.
  const args = process.argv.slice(2);
  const { values } = parseArgs({
    args: args[0] === '--' ? args.slice(1) : args,
    options: {
      sources: { type: 'string', default: 'src/presets/photo-sources.json' },
      table: { type: 'string', default: 'src/presets/photos.json' },
      images: { type: 'string', default: 'public/preset-img' },
      sheet: { type: 'string' },
    },
  });
  return values;
}

async function readJson(path: string): Promise<unknown> {
  return JSON.parse(await readFile(path, 'utf8'));
}

async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

/** Makes requests one at a time, `gap` apart, and again when the other side asks for patience. */
function createClient(gap: number) {
  let last = -Infinity;
  return async function get<T>(url: string, read: (response: Response) => Promise<T>, busy: (body: T) => boolean): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      await wait(Math.max(0, last + gap - performance.now()));
      const response = await fetch(url, REQUEST);
      last = performance.now();
      const refused = response.status === 429 || response.status === 503;
      if (!refused) {
        if (!response.ok) throw new Refusal(`HTTP ${response.status} for ${url}`);
        const body = await read(response);
        last = performance.now();
        if (!busy(body)) return body;
      }
      if (attempt === RETRIES) throw new Refusal(`still refused after ${RETRIES} more tries: ${url}`);
      const pause = retryAfter(response.headers.get('retry-after'));
      console.log(`asked to wait ${Math.round(pause / 1000)} s`);
      await wait(pause);
    }
  };
}

/** The header holds seconds or a date. */
function retryAfter(header: string | null): number {
  if (header === null || header.trim() === '') return RETRY_MS;
  const ms = /^\s*\d+\s*$/.test(header) ? Number(header) * 1000 : Date.parse(header) - Date.now();
  return Number.isNaN(ms) ? RETRY_MS : Math.max(0, ms);
}

const askApi = createClient(API_GAP_MS);
const download = createClient(DOWNLOAD_GAP_MS);

const isLagging = (reply: unknown) => isObject(reply) && isObject(reply.error) && reply.error.code === 'maxlag';

const hitFor = ({ source }: Wanted): PageHit => ({ index: 0, title: source, file: source, thumb: '' });

/** Everything Commons lets through, or a refusal that names every file it does not. */
async function lookUp(wanted: readonly Wanted[]): Promise<Found[]> {
  const found: Found[] = [];
  const errors: string[] = [];
  for (let at = 0; at < wanted.length; at += FILES_PER_REQUEST) {
    const batch = wanted.slice(at, at + FILES_PER_REQUEST);
    const url = `${infoUrl(batch.map(hitFor))}&maxlag=5`;
    const reply = await askApi(url, (response): Promise<unknown> => response.json(), isLagging);
    if (isObject(reply) && 'error' in reply) throw new Refusal(`Commons refused the request: ${JSON.stringify(reply.error)}`);
    for (const one of batch) {
      const [candidate] = parseInfo(reply, [hitFor(one)], plainText);
      const problem = problemWith(candidate);
      if (candidate && problem === null) {
        const credit = { ...candidate.credit, author: one.author ?? candidate.credit.author };
        const file = fileFor(one.deck, one.card, candidate.sha1);
        found.push({ ...one, file, candidate: { ...candidate, credit } });
      } else {
        errors.push(`${one.deck}, "${one.card}", ${one.source}: ${problem}`);
      }
    }
    console.log(`looked up ${Math.min(at + FILES_PER_REQUEST, wanted.length)} of ${wanted.length}`);
  }
  if (errors.length > 0) throw new Refusal(errors.join('\n'));
  return found;
}

function problemWith(candidate: Candidate | undefined): string | null {
  if (!candidate) return 'missing, or its type, licence or author does not pass the filter';
  const { credit, restrictions, sha1 } = candidate;
  if (restrictions !== '') return `restricted (${restrictions})`;
  if (!/^[0-9a-f]{40}$/.test(sha1)) return 'no hash of the file';
  if (/^CC BY/i.test(credit.license) && credit.licenseUrl === undefined) return 'no link to its licence';
  const markup = Object.values(credit).find((text) => /[<>]|&(?:#\w+|[a-z][a-z\d]*);/i.test(text));
  return markup === undefined ? null : `markup left in its credit (${markup})`;
}

async function fetchPicture({ deck, card, file, candidate }: Found): Promise<Picture> {
  const original = await download(candidate.download, async (response) => Buffer.from(await response.arrayBuffer()), () => false);
  const { data: bytes, info } = await sharp(original)
    .rotate()
    .resize({ width: LONG_SIDE, height: LONG_SIDE, fit: 'inside', withoutEnlargement: true })
    .webp({ quality: QUALITY })
    .toBuffer({ resolveWithObject: true });
  const { sha1, credit } = candidate;
  return { file, bytes, entry: { deck, card, width: info.width, height: info.height, sha1: shortHash(sha1), credit } };
}

/** The pictures under `images`, by their names in the table. Anything else there is not ours. */
async function listPictures(images: string): Promise<string[]> {
  if (!(await exists(images))) return [];
  const names = await readdir(images, { recursive: true });
  return names.map((name) => name.split(sep).join('/')).filter((name) => PRESET_FILE.test(name));
}

const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (sign) => `&#${sign.charCodeAt(0)};`);

function creditText(credit: Credit): string {
  const { key, params } = creditParts(credit);
  return t(key, params);
}

async function sheetHtml(table: PhotoTable, images: string): Promise<string> {
  const figures = await Promise.all(
    Object.entries(table).map(async ([file, { deck, card, credit }]) => {
      const bytes = await readFile(join(images, file));
      return `<figure>
<img src="data:image/webp;base64,${bytes.toString('base64')}" alt="">
<figcaption><b>${escapeHtml(card)}</b> (${escapeHtml(deck)})<br>${escapeHtml(creditText(credit))}<br>
<a href="${escapeHtml(credit.source)}">${escapeHtml(credit.source)}</a></figcaption>
</figure>`;
    }),
  );
  return `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<title>Pictures of the built-in decks</title>
<style>
body { display: grid; grid-template-columns: repeat(auto-fill, minmax(16rem, 1fr)); gap: 1.5rem; margin: 1.5rem; font: 0.875rem/1.5 sans-serif }
figure { margin: 0; overflow-wrap: anywhere }
img { width: 100%; height: 14rem; object-fit: contain; background: #ddd }
</style>
${figures.join('\n')}
</html>
`;
}

async function run(): Promise<void> {
  const options = readOptions();
  const asked = wantedPhotos(await readJson(options.sources), PRESET_DECKS);
  if (!asked.ok) throw new Refusal(asked.errors.join('\n'));
  const before = sanitizePhotoTable((await exists(options.table)) ? await readJson(options.table) : {});
  const found = await lookUp(asked.wanted);

  // Nothing is written before everything is here, so a run that fails changes nothing.
  const next: Record<string, PhotoEntry> = {};
  const fetched: Picture[] = [];
  for (const one of found) {
    const { file, candidate } = one;
    const known = Object.hasOwn(before, file) ? before[file] : undefined;
    if (known?.sha1 === shortHash(candidate.sha1) && (await exists(join(options.images, file)))) {
      next[file] = { ...known, deck: one.deck, card: one.card, credit: candidate.credit };
      continue;
    }
    const picture = await fetchPicture(one);
    fetched.push(picture);
    next[file] = picture.entry;
    console.log(`fetched ${file}`);
  }

  for (const { file, bytes } of fetched) {
    const path = join(options.images, file);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, bytes);
  }
  const table = Object.fromEntries(Object.entries(next).sort(([a], [b]) => (a < b ? -1 : 1)));
  await writeFile(options.table, `${JSON.stringify(table, null, 2)}\n`);

  const present = await listPictures(options.images);
  const unwanted = present.filter((file) => !Object.hasOwn(table, file));
  for (const file of unwanted) await unlink(join(options.images, file));
  const removed = new Set([...unwanted, ...Object.keys(before).filter((file) => !Object.hasOwn(table, file))]);

  if (options.sheet !== undefined) {
    await mkdir(dirname(options.sheet), { recursive: true });
    await writeFile(options.sheet, await sheetHtml(table, options.images));
  }
  console.log(`kept ${found.length - fetched.length}, fetched ${fetched.length}, removed ${removed.size}`);
}

try {
  await run();
} catch (error) {
  console.error(error instanceof Error ? (error instanceof Refusal ? error.message : error.stack) : error);
  process.exitCode = 1;
}
