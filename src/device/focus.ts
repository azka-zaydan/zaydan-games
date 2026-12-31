/** Whether the player has gone to another control since the focus was at `from`. One that was only lost counts as no. */
export function movedOn(from: Element | null): boolean {
  const at = document.activeElement;
  return at !== null && at !== document.body && at !== from;
}
