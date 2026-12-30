const FORMAT = 'deflate-raw';
const PART_BYTES = 512; // of input given at a time, which inflate to about half a megabyte at most

/** Whether the browser has raw deflate in both directions. Some have the streams without this format. */
export function canDeflate(): boolean {
  try {
    new CompressionStream(FORMAT);
    new DecompressionStream(FORMAT);
    return true;
  } catch {
    return false;
  }
}

/** Raw deflate. Rejects when the browser cannot. */
export async function deflateRaw(bytes: Uint8Array): Promise<Uint8Array> {
  const whole = new Blob([bytes.slice()]); // the copy never lies in shared memory, which a Blob does not take
  const deflated = whole.stream().pipeThrough(new CompressionStream(FORMAT));
  return new Uint8Array(await new Response(deflated).arrayBuffer());
}

/** null when the input is not a whole raw-deflate stream or the output passes `max` bytes; reading stops there. Never throws. */
export async function inflateRaw(bytes: Uint8Array, max: number): Promise<Uint8Array | null> {
  try {
    const reader = inParts(bytes).pipeThrough(new DecompressionStream(FORMAT)).getReader();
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

/** Gives the next part only once it is asked for: a decompressor inflates all of a part before any of it can be read. */
function inParts(bytes: Uint8Array): ReadableStream<Uint8Array<ArrayBuffer>> {
  let at = 0;
  return new ReadableStream(
    {
      pull(controller) {
        if (at < bytes.length) controller.enqueue(bytes.slice(at, (at += PART_BYTES)));
        else controller.close();
      },
    },
    { highWaterMark: 0 },
  );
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
