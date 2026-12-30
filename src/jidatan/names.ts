/** The day as a deck name is made from it, e.g. "30 Des 2026". Without a time zone, the device's own counts. */
export function dayName(ms: number, timeZone?: string): string {
  return new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', year: 'numeric', timeZone }).format(ms);
}

const KB = 1024;

/** The size of a file, e.g. "340 KB" or "1,2 MB". */
export function sizeName(bytes: number): string {
  const kilobytes = Math.max(1, Math.round(bytes / KB));
  return kilobytes < KB ? `${kilobytes} KB` : `${(bytes / KB / KB).toFixed(1).replace('.', ',')} MB`;
}
