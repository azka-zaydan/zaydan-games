/** null when the bytes are not UTF-8. A byte order mark stays in the text, for the check of what was read to refuse. */
export function strictText(bytes: Uint8Array): string | null {
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    return null;
  }
}
