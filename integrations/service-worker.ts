import type { AstroIntegration } from 'astro';
import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type BuiltFile, buildPrecache } from './precache';

const BUILD_MARK = '__BUILD__'; // in `Base.astro`

async function hashFiles(root: string): Promise<BuiltFile[]> {
  const entries = await readdir(root, { recursive: true, withFileTypes: true });
  return Promise.all(
    entries
      .filter((entry) => entry.isFile())
      .map(async (entry) => {
        const file = join(entry.parentPath, entry.name);
        const hash = createHash('sha256')
          .update(await readFile(file))
          .digest('hex');
        return { path: relative(root, file).split(sep).join('/'), hash };
      }),
  );
}

/** Writes the version into every page. After the hashing, since the version is made from the pages as well. */
async function stampPages(root: string, version: string): Promise<void> {
  const names = await readdir(root, { recursive: true });
  for (const name of names.filter((path) => path.endsWith('.html'))) {
    const file = join(root, name);
    const html = await readFile(file, 'utf8');
    if (!html.includes(BUILD_MARK)) throw new Error(`${name} has no place for the version`);
    await writeFile(file, html.replace(BUILD_MARK, () => version));
  }
}

export default function serviceWorker(): AstroIntegration {
  return {
    name: 'service-worker',
    hooks: {
      'astro:build:done': async ({ dir, logger }) => {
        const root = fileURLToPath(dir);
        const template = await readFile(new URL('./sw-template.js', import.meta.url), 'utf8');
        const { version, urls, pictures } = buildPrecache(await hashFiles(root), template);
        const worker = template
          .replace('__VERSION__', () => version)
          .replace('__URLS__', () => JSON.stringify(urls))
          .replace('__PRESET_IMAGES__', () => JSON.stringify(pictures));
        await writeFile(join(root, 'sw.js'), worker);
        await stampPages(root, version);
        logger.info(`sw.js version ${version}, ${urls.length} urls`);
      },
    },
  };
}
