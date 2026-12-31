// Asks Wikipedia and Commons for pictures. The network and the browser arrive through `WikiDeps`.
import { isObject } from '../core/media/types';
import {
  WIKI_SHOWN,
  WIKI_WANTED,
  fileHits,
  infoUrl,
  lookupChunks,
  parseInfo,
  parseSearch,
  searchUrl,
  type Candidate,
  type WikiLang,
} from '../core/media/wiki';

export type WikiError = 'offline' | 'limit' | 'failed';
export type WikiResult = { ok: true; candidates: Candidate[] } | { ok: false; reason: WikiError };

export interface WikiDeps {
  fetch: typeof fetch;
  online: () => boolean;
  toText: (html: string) => string;
}

type Reply = { ok: true; reply: unknown } | { ok: false; reason: WikiError };

const LANGS: readonly WikiLang[] = ['id', 'en'];
// Without headers of its own a request needs no permission from the other side first. A redirect counts as a failure:
// only the address that was checked may answer.
const REQUEST: RequestInit = { credentials: 'omit', redirect: 'error' };

export async function findPictures(query: string, deps: WikiDeps): Promise<WikiResult> {
  if (!deps.online()) return { ok: false, reason: 'offline' };
  const found = new Map<string, Candidate>(); // by the page of the file, which two articles can share
  for (const lang of LANGS) {
    if (found.size >= WIKI_WANTED) break;
    const asked = await askWiki(lang, query, deps);
    if (!asked.ok) {
      if (found.size === 0) return asked;
      break;
    }
    for (const candidate of asked.candidates) {
      const { source } = candidate.credit;
      if (!found.has(source)) found.set(source, candidate);
    }
  }
  return { ok: true, candidates: [...found.values()].slice(0, WIKI_SHOWN) };
}

/** The Commons files among `files` that pass the same filter as a search result, by file name. One request per group of `lookupChunks`, one after another; a request that fails leaves its files out. Empty when offline. Never rejects. */
export async function lookUpPictures(files: readonly string[], deps: WikiDeps): Promise<Map<string, Candidate>> {
  const found = new Map<string, Candidate>();
  if (!deps.online()) return found;
  for (const chunk of lookupChunks(files)) {
    const hits = fileHits(chunk);
    const described = await getJson(infoUrl(hits), deps);
    if (!described.ok) continue;
    // One hit at a time, since a candidate does not say which file it was made for.
    for (const hit of hits) {
      const [candidate] = parseInfo(described.reply, [hit], deps.toText);
      if (candidate) found.set(hit.file, candidate);
    }
  }
  return found;
}

/** The picture's bytes; null when the reply is not an image or the request fails. */
export async function downloadPicture(candidate: Candidate, deps: WikiDeps): Promise<Blob | null> {
  try {
    const response = await deps.fetch(candidate.download, REQUEST);
    const isImage = response.headers.get('content-type')?.startsWith('image/') ?? false;
    return response.ok && isImage ? await response.blob() : null;
  } catch {
    return null;
  }
}

async function askWiki(lang: WikiLang, query: string, deps: WikiDeps): Promise<WikiResult> {
  const searched = await getJson(searchUrl(lang, query), deps);
  if (!searched.ok) return searched;
  const hits = parseSearch(searched.reply);
  if (hits.length === 0) return { ok: true, candidates: [] };
  const described = await getJson(infoUrl(hits), deps);
  if (!described.ok) return described;
  return { ok: true, candidates: parseInfo(described.reply, hits, deps.toText) };
}

async function getJson(url: string, deps: WikiDeps): Promise<Reply> {
  try {
    const response = await deps.fetch(url, REQUEST);
    if (response.status === 429) return { ok: false, reason: 'limit' };
    if (!response.ok) return { ok: false, reason: 'failed' };
    const reply: unknown = await response.json();
    // The API reports its own failures with a status of 200.
    return isObject(reply) && 'error' in reply ? { ok: false, reason: 'failed' } : { ok: true, reply };
  } catch {
    return { ok: false, reason: 'failed' };
  }
}
