/** An unsigned 32-bit seed. */
export function randomSeed(): number {
  return crypto.getRandomValues(new Uint32Array(1))[0];
}

/** A new unique id (crypto.randomUUID). */
export function randomId(): string {
  return crypto.randomUUID();
}
