/** Asks the browser not to clear this site's data by itself. Resolves false when it says no or cannot be asked. */
export async function keepStorage(): Promise<boolean> {
  try {
    return (await navigator.storage?.persist?.()) === true;
  } catch {
    return false;
  }
}
