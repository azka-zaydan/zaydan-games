// Ways to get something off this device. The browser allows them only while the tap that asked still counts, so
// each one asks the browser before it waits for anything.
import { isStandalone } from '../pwa/prompt';
import { isIOS } from './platform';

export type FileWay = 'share' | 'download';

const REVOKE_MS = 300_000; // Safari reads the file only once its question is answered, which can take a while

export function canShareLinks(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.share === 'function';
}

/** Called straight from a tap. 'cancelled' when the player closed the sheet. Never throws. */
export function shareLink(url: string): Promise<'sent' | 'cancelled' | 'failed'> {
  return share({ url });
}

async function share(data: ShareData): Promise<'sent' | 'cancelled' | 'failed'> {
  try {
    await navigator.share(data);
    return 'sent';
  } catch (error) {
    return error instanceof DOMException && error.name === 'AbortError' ? 'cancelled' : 'failed';
  }
}

/** Called straight from a tap. false when the browser refuses. Never throws. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text); // the clipboard is missing in some browsers, which throws here
    return true;
  } catch {
    return false;
  }
}

/**
 * How a file can leave this browser. The installed app on iOS cannot download, and the sheets of other systems do not
 * take an archive.
 */
export function fileWays(): FileWay[] {
  if (!isIOS()) return ['download'];
  if (isStandalone()) return ['share'];
  return canShareLinks() ? ['share', 'download'] : ['download'];
}

/** Hands bytes over to the browser, which can hold them outside the memory of the page. */
export function keepPart(bytes: Uint8Array<ArrayBuffer>): Blob {
  return new Blob([bytes]);
}

/** Each part becomes a Blob of its own, unless it is one, so that the browser need not hold one contiguous copy. */
export function makeFile(name: string, parts: readonly BlobPart[]): File {
  const blobs = parts.map((part) => (part instanceof Blob ? part : new Blob([part])));
  return new File(blobs, name, { type: 'application/zip' });
}

/** Called straight from a tap. 'cancelled' when the player closed the sheet. Never throws. */
export function shareFile(file: File): Promise<'sent' | 'cancelled' | 'failed'> {
  // Nothing next to the file: a title or a text would be sent as a message of its own.
  return share({ files: [file] });
}

/** Called straight from a tap. */
export function downloadFile(file: File): void {
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = file.name;
  document.body.append(link); // some browsers ignore a link that is not in the page
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), REVOKE_MS);
}
