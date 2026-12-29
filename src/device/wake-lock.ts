// `async` turns a missing API, which throws, into the same rejection as a refusal.
async function requestLock(): Promise<WakeLockSentinel> {
  return navigator.wakeLock.request('screen');
}

async function releaseLock(sentinel: WakeLockSentinel): Promise<void> {
  await sentinel.release();
}

export function createWakeLock(): { hold(): void; release(): void } {
  let held: WakeLockSentinel | null = null;
  let asking = false;
  let wanted = false;

  function drop(sentinel: WakeLockSentinel): void {
    // A lock that will not release is the browser's to end.
    releaseLock(sentinel).catch(() => {});
  }

  function keep(sentinel: WakeLockSentinel): void {
    asking = false;
    if (!wanted) {
      drop(sentinel);
      return;
    }
    // Taken away before it got here: its `release` event is already past.
    if (sentinel.released) return;
    held = sentinel;
    sentinel.addEventListener('release', () => {
      if (held === sentinel) held = null;
    });
  }

  return {
    hold() {
      wanted = true;
      if (held || asking) return;
      asking = true;
      requestLock()
        .then(keep)
        // Without a lock the screen may dim, and the next `hold` asks again.
        .catch(() => {
          asking = false;
        });
    },
    release() {
      wanted = false;
      if (!held) return;
      drop(held);
      held = null;
    },
  };
}
