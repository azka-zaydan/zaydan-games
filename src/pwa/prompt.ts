// Keeps the browser's offer to install the app, so that a screen can show it when the player asks.

// Not in the DOM typings.
interface InstallPromptEvent extends Event {
  prompt(): Promise<unknown>;
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

let watching = false;
let kept: InstallPromptEvent | undefined;

/** Call once when the page loads: keeps the browser's install offer for later and stops its own banner. */
export function watchInstallPrompt(): void {
  if (watching || typeof window === 'undefined') return;
  watching = true;
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    kept = event as InstallPromptEvent;
  });
  window.addEventListener('appinstalled', () => {
    kept = undefined;
  });
}

export function canPromptInstall(): boolean {
  return kept !== undefined;
}

/** Shows the kept offer. It can be shown once; afterwards `canPromptInstall()` is false. */
export async function promptInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
  const offer = kept;
  if (!offer) return 'unavailable';
  kept = undefined;
  try {
    // Nothing waits before this: browsers only allow it inside the tap itself.
    await offer.prompt();
    return (await offer.userChoice).outcome;
  } catch {
    return 'dismissed';
  }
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
