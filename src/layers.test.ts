// Keeps the layers apart: what each folder may import, and which parts of the browser it may touch by itself.
import { readFileSync, readdirSync } from 'node:fs';
import { posix } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = new URL('./', import.meta.url);
const isTestCode = (path: string) => /\.test\.ts$|(^|\/)test-support(\.ts)?$/.test(path);
const sources = readdirSync(SRC, { recursive: true, encoding: 'utf8' })
  .map((path) => path.replaceAll('\\', '/'))
  .filter((path) => /\.(ts|svelte|astro)$/.test(path) && !isTestCode(path));

const layerOf = (path: string) => path.split('/')[0];
const isService = (path: string) => /^jidatan\/.*\.ts$/.test(path);

/** The folders of `src/` that a layer may import from, and its packages. A layer that is not here may import anything. */
const MAY_IMPORT: Record<string, readonly string[] | undefined> = {
  core: ['core'],
  data: ['data', 'core', 'idb'],
  device: ['device', 'core'],
  pwa: ['pwa', 'device', 'core'],
};

/** A name used by itself or as a part of the window; not a property of something else, a key or a type. */
const globals = (names: string) =>
  new RegExp(`(?<![\\w$.]|typeof )(?:(?:window|globalThis|self|document)\\??\\.)?\\b(?:${names})\\b(?!\\??:)`, 'g');

const STORAGE = globals('indexedDB|IDB\\w+');
const BROWSER = [
  globals('navigator|location|history|matchMedia|crypto|localStorage|sessionStorage|caches'),
  /\bnew (?:Blob|File)\b|\b(?:createObjectURL|revokeObjectURL|userAgent)\b/g,
];
/** What a function has to be given, so that a test can give it something else. */
const SURROUNDINGS = [
  globals('document|window|globalThis|self|performance|fetch'),
  globals('setTimeout|setInterval|requestAnimationFrame|requestIdleCallback|queueMicrotask'),
  /\bMath\.random\b|\bDate\.now\b|\bnew Date\(\)/g,
];

/** Files that a rule leaves out, each with the reason. */
const EXCEPTIONS: Record<string, string | undefined> = {
  'jidatan/devices.ts': 'puts together what the services are given',
  'jidatan/fit-text.ts': 'measures the element it is attached to, and waits for the fonts of the page',
};

const withoutComments = (source: string) =>
  source.replace(/\/\*[\s\S]*?\*\/|<!--[\s\S]*?-->|(?<!:)\/\/.*/g, '');

interface Import {
  from: string; // a path in `src/`, or a package
  typeOnly: boolean;
}

function importsOf(path: string, code: string): Import[] {
  const found = code.matchAll(/\b(?:import|export)\s+(type\s)?[^;'"]*?\bfrom\s*['"]([^'"]+)['"]|\bimport\s*\(?\s*['"]([^'"]+)['"]/g);
  return [...found].map(([, type, from, bare]) => {
    const name = from ?? bare;
    return {
      from: name.startsWith('.') ? posix.join(posix.dirname(path), name) : name,
      typeOnly: type !== undefined,
    };
  });
}

function breaches(path: string, source: string): string[] {
  const code = withoutComments(source);
  const layer = layerOf(path);
  const service = isService(path) && EXCEPTIONS[path] === undefined;

  const allowed = MAY_IMPORT[layer];
  const imports = importsOf(path, code).filter(
    ({ from, typeOnly }) =>
      isTestCode(from) ||
      (allowed && !allowed.includes(layerOf(from))) ||
      (layer !== 'data' && from === 'idb') ||
      (service && !typeOnly && (['data', 'device', 'pwa'].includes(layerOf(from)) || from === 'jidatan/devices')),
  );

  const forbidden = [
    ...(layer === 'data' ? [] : [STORAGE]),
    ...(layer === 'device' || layer === 'pwa' ? [] : BROWSER),
    ...(layer === 'core' || service ? SURROUNDINGS : []),
    ...(layer === 'core' ? [globals('TextDecoder')] : []),
  ];
  const used = forbidden.flatMap((pattern) => [...code.matchAll(pattern)].map(([name]) => name));
  return [...imports.map(({ from }) => `imports ${from}`), ...new Set(used.map((name) => `uses ${name}`))];
}

describe('the layers', () => {
  it('reads the sources', () => {
    for (const layer of ['core', 'data', 'device', 'pwa', 'jidatan']) {
      expect(sources.filter((path) => layerOf(path) === layer).length, layer).toBeGreaterThan(2);
    }
    for (const path of Object.keys(EXCEPTIONS)) expect(sources).toContain(path);
  });

  it.each(sources)('%s stays in its layer', (path) => {
    expect(breaches(path, readFileSync(new URL(path, SRC), 'utf8'))).toEqual([]);
  });

  it.each([
    ['core/a.ts', `import { t } from '../i18n';`, 'imports i18n'],
    ['core/a.ts', `import {\n  type A,\n  b,\n} from '../device/b';`, 'imports device/b'],
    ['core/a.ts', `import type { A } from '../data/a';`, 'imports data/a'],
    ['core/a.ts', `export { a } from 'idb';`, 'imports idb'],
    ['core/a.ts', 'const at = Date.now();', 'uses Date.now'],
    ['core/a.ts', 'const id = crypto.randomUUID();', 'uses crypto'],
    ['core/a.ts', 'setTimeout(run, 5);', 'uses setTimeout'],
    ['data/a.ts', 'await navigator.storage.persist();', 'uses navigator'],
    ['data/a.ts', `import { a } from '../jidatan/a';`, 'imports jidatan/a'],
    ['device/a.ts', `import { a } from '../pwa/a';`, 'imports pwa/a'],
    ['device/a.ts', `indexedDB.open('a');`, 'uses indexedDB'],
    ['jidatan/a.ts', `import { a } from '../device/a';`, 'imports device/a'],
    ['jidatan/a.ts', `import { after } from './devices';`, 'imports jidatan/devices'],
    ['jidatan/a.ts', 'const now = performance.now();', 'uses performance'],
    ['jidatan/A.svelte', 'window.location.reload();', 'uses window.location'],
    ['jidatan/A.svelte', 'const file = new Blob([bytes]);', 'uses new Blob'],
    ['jidatan/A.svelte', `const { a } = await import('../core/test-support');`, 'imports core/test-support'],
  ])('would find in %s: %s', (path, source, breach) => {
    expect(breaches(path, source)).toEqual([breach]);
  });

  it.each([
    ['core/a.ts', `// the history of navigator\nconst url = 'https://a.test'; /* window */`],
    ['core/a.ts', `const query = new URLSearchParams({ q }); new TextEncoder().encode(\`\${query}\`);`],
    ['jidatan/a.ts', `import type { A } from '../device/a';\ndeps.setTimeout(run, 5); type B = { fetch: typeof fetch };`],
    ['jidatan/A.svelte', `import { after } from './devices';`],
    ['jidatan/A.svelte', 'const now = Date.now(); window.scrollTo(0, 0);'],
    ['device/a.ts', 'location.hash; new Blob([bytes]);'],
  ])('would let %s pass: %s', (path, source) => {
    expect(breaches(path, source)).toEqual([]);
  });
});
