// Keeps the browser's offer to install the app, so that a screen can show it when the player asks.

// Not in the DOM typings.
interface InstallPromptEvent extends Event {
  prompt(): Promise<unknown>;
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

let watching = false;
let kept: InstallPromptEvent | undefined;
const listeners = new Set<() => void>();

function keep(offer: InstallPromptEvent | undefined): void {
  kept = offer;
  for (const run of listeners) run();
}

/** Call once when the page loads: keeps the browser's install offer for later and stops its own banner. */
export function watchInstallPrompt(): void {
  if (watching || typeof window === 'undefined') return;
  watching = true;
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    keep(event as InstallPromptEvent);
  });
  window.addEventListener('appinstalled', () => keep(undefined));
}

export function canPromptInstall(): boolean {
  return kept !== undefined;
}

/** Shows the kept offer. It can be shown once; afterwards `canPromptInstall()` is false. */
export async function promptInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
  const offer = kept;
  if (!offer) return 'unavailable';
  keep(undefined);
  try {
    // Nothing waits before this: browsers only allow it inside the tap itself.
    await offer.prompt();
    return (await offer.userChoice).outcome;
  } catch {
    return 'dismissed';
  }
}

/** Runs `run` each time the answer of `canPromptInstall()` may have changed. Returns how to stop. */
export function onInstallChange(run: () => void): () => void {
  listeners.add(run);
  return () => void listeners.delete(run);
}

export type InstallOffer = 'prompt' | 'steps';

/** How this visit can be led to installing; null when it runs installed or the browser gives no way. */
export function installOffer({
  standalone,
  canPrompt,
  ios,
}: {
  standalone: boolean;
  canPrompt: boolean;
  ios: boolean;
}): InstallOffer | null {
  if (standalone) return null;
  if (canPrompt) return 'prompt';
  // Safari never asks by itself, but the player can add the page to the Home Screen.
  return ios ? 'steps' : null;
}

/** Running as an installed app (display mode standalone, fullscreen or minimal-ui, or iOS `navigator.standalone`). */
export function isStandalone(): boolean {
  if (typeof navigator !== 'undefined' && 'standalone' in navigator && navigator.standalone === true) {
    return true;
  }
  if (typeof matchMedia !== 'function') return false;
  return ['standalone', 'fullscreen', 'minimal-ui'].some(
    (mode) => matchMedia(`(display-mode: ${mode})`).matches,
  );
}
