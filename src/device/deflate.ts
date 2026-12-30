const FORMAT = 'deflate-raw';

export function canDeflate(): boolean {
  return typeof CompressionStream === 'function' && typeof DecompressionStream === 'function';
}

/** Raw deflate. Rejects when the browser cannot. */
export async function deflateRaw(bytes: Uint8Array): Promise<Uint8Array> {
  const deflated = streamOf(bytes).pipeThrough(new CompressionStream(FORMAT));
  return new Uint8Array(await new Response(deflated).arrayBuffer());
}

/** null when the input is not a whole raw-deflate stream or the output passes `max` bytes; reading stops there. Never throws. */
export async function inflateRaw(bytes: Uint8Array, max: number): Promise<Uint8Array | null> {
  try {
    const reader = streamOf(bytes).pipeThrough(new DecompressionStream(FORMAT)).getReader();
    const parts: Uint8Array[] = [];
    let length = 0;
    // A stream that was cut off, or has something after its end, makes a read reject.
    for (let read = await reader.read(); !read.done; read = await reader.read()) {
      length += read.value.length;
      if (length > max) {
        await reader.cancel();
        return null;
      }
      parts.push(read.value);
    }
    return joined(parts, length);
  } catch {
    return null;
  }
}

function streamOf(bytes: Uint8Array): ReadableStream<Uint8Array<ArrayBuffer>> {
  return new Blob([bytes.slice()]).stream(); // the copy never lies in shared memory, which a Blob does not take
}

function joined(parts: readonly Uint8Array[], length: number): Uint8Array {
  const whole = new Uint8Array(length);
  let at = 0;
  for (const part of parts) {
    whole.set(part, at);
    at += part.length;
  }
  return whole;
}
