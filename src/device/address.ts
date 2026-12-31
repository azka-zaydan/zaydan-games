/** The address of this page, without query and fragment. */
export function pageAddress(): string {
  return location.origin + location.pathname;
}

/** What stands behind the address, with its `#`; '' when nothing does. */
export function readFragment(): string {
  return location.hash;
}

/** Takes the fragment off the address, without a new entry in the history. */
export function clearFragment(): void {
  history.replaceState(history.state, '', location.pathname + location.search);
}

/** Puts a fragment, with its `#`, behind the address, without a new entry in the history and without a report of it. */
export function keepFragment(fragment: string): void {
  history.replaceState(history.state, '', location.pathname + location.search + fragment);
}

/** Reports the fragment each time it changes on the open page. Returns how to stop. */
export function onFragment(run: (fragment: string) => void): () => void {
  const report = () => run(readFragment());
  window.addEventListener('hashchange', report);
  return () => window.removeEventListener('hashchange', report);
}
