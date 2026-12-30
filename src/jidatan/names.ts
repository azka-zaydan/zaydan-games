/** The day as a deck name is made from it, e.g. "30 Des 2026". Without a time zone, the device's own counts. */
export function dayName(ms: number, timeZone?: string): string {
  return new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', year: 'numeric', timeZone }).format(ms);
}
