// Ways to get something off this device. The browser allows them only while the tap that asked still counts, so
// each one asks the browser before it waits for anything.

export function canShareLinks(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.share === 'function';
}

/** Called straight from a tap. 'cancelled' when the player closed the sheet. Never throws. */
export async function shareLink(url: string): Promise<'sent' | 'cancelled' | 'failed'> {
  try {
    await navigator.share({ url });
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
