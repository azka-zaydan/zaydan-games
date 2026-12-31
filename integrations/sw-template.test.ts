// @vitest-environment node
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { expect, it } from 'vitest';

interface Asked {
  url: string;
  cache: string | undefined;
}

/** Installs the worker outside a browser, and gives what it asks for. */
async function install(urls: readonly string[]): Promise<Asked[]> {
  const source = readFileSync(new URL('./sw-template.js', import.meta.url), 'utf8')
    .replace('__URLS__', JSON.stringify(urls))
    .replace('__PRESET_IMAGES__', '[]');
  const asked: Asked[] = [];
  const waits: Promise<unknown>[] = [];
  const cache = { addAll: async (requests: Asked[]) => void asked.push(...requests) };
  runInNewContext(source, {
    self: {
      addEventListener(type: string, run: (event: object) => void) {
        if (type === 'install') run({ waitUntil: (work: Promise<unknown>) => waits.push(work) });
      },
    },
    caches: { open: async () => cache },
    Request: class {
      cache: string | undefined;
      constructor(readonly url: string, init?: RequestInit) {
        this.cache = init?.cache;
      }
    },
  });
  await Promise.all(waits);
  return asked.map(({ url, cache: mode }) => ({ url, cache: mode }));
}

it('keeps nothing from the cache of the browser, which can still have the version before', async () => {
  expect(await install(['/', '/a.js'])).toEqual([
    { url: '/', cache: 'reload' },
    { url: '/a.js', cache: 'reload' },
  ]);
});
