// Gets the Wikipedia pictures that a received deck names. The network, the decoder and the store arrive
// through `SharedPictureDeps`.
import type { MediaRecord } from '../core/media/types';
import type { Candidate } from '../core/media/wiki';
import type { Imported } from '../device/photo';
import { downloadPicture, lookUpPictures, type WikiDeps } from './wiki';

export interface SharedPictureDeps {
  wiki: WikiDeps;
  importPhoto(file: Blob): Promise<Imported>; // device/photo
  add(record: MediaRecord): Promise<boolean>; // Pictures.add
  newId(): string;
  now(): number;
  onProgress(done: number, total: number): void; // after each file, also a failed one
  stopped(): boolean; // the player gave up; nothing more is asked or stored
}

/** Downloads and stores the Commons pictures a received deck names, one after another. The media id by file, for those that worked. Never rejects. */
export async function fetchSharedPictures(
  files: readonly string[],
  deps: SharedPictureDeps,
): Promise<Map<string, string>> {
  const ids = new Map<string, string>();
  const candidates = await lookUpPictures(files, stoppable(deps));
  const tried = new Set<string>(); // a file named twice is asked for once
  for (const [index, file] of files.entries()) {
    if (deps.stopped()) break;
    const candidate = candidates.get(file);
    if (candidate && !tried.has(file)) {
      tried.add(file);
      // A picture that cannot be stored costs only itself.
      const id = await store(candidate, deps).catch(() => null);
      if (id !== null) ids.set(file, id);
      if (deps.stopped()) break;
    }
    deps.onProgress(index + 1, files.length);
  }
  return ids;
}

/** The media id of the stored picture; null when there is none, also because the player gave up on the way. */
async function store(candidate: Candidate, deps: SharedPictureDeps): Promise<string | null> {
  const file = await downloadPicture(candidate, deps.wiki);
  if (!file || deps.stopped()) return null;
  const photo = await deps.importPhoto(file);
  if (!photo.ok || deps.stopped()) return null;
  const { bytes, type, width, height } = photo;
  const id = deps.newId();
  const saved = await deps.add({ id, bytes, type, width, height, createdAt: deps.now(), credit: candidate.credit });
  return saved ? id : null;
}

/** The way to Wikimedia, closed once the player has given up: a lookup of many files takes several requests. */
function stoppable({ wiki, stopped }: SharedPictureDeps): WikiDeps {
  return {
    ...wiki,
    fetch: async (input, init) => {
      if (stopped()) throw new Error('stopped');
      return wiki.fetch(input, init);
    },
  };
}
