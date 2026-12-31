// Draws the pictures that a chat app shows with a link to the site. Run by hand with `pnpm og`, never by the build;
// it needs the Chromium of `npx playwright install chromium`.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';
import { id } from '../src/i18n/id.ts';

// `accent`, `italic` and `marked` are the words of `text` that stand out.
const CARDS = [
  {
    file: 'default.png',
    label: 'GAMES.ZAYDAN.TECH · N°01 · GAMES / VOL.01',
    text: id['site.description'],
    accent: 'game',
    italic: 'nongkrong',
    marked: 'langsung main',
  },
  {
    file: 'jidatan.png',
    label: 'GAMES.ZAYDAN.TECH · N°01 · JIDATAN',
    text: id['game.jidatan.card'],
    accent: 'taro',
    italic: 'jidat',
    marked: 'lu nebak',
  },
];

const root = new URL('../', import.meta.url);

async function fontFace(family, weight, style, file) {
  const bytes = await readFile(new URL(`node_modules/@fontsource${file}`, root));
  return `@font-face { font-family: ${family}; font-weight: ${weight}; font-style: ${style};
    src: url(data:font/woff2;base64,${bytes.toString('base64')}) format('woff2') }`;
}

const fonts = await Promise.all([
  fontFace('Fraunces', '100 900', 'normal', '-variable/fraunces/files/fraunces-latin-wght-normal.woff2'),
  fontFace('Fraunces', '100 900', 'italic', '-variable/fraunces/files/fraunces-latin-wght-italic.woff2'),
  fontFace('SpaceMono', '700', 'normal', '/space-mono/files/space-mono-latin-700-normal.woff2'),
]);
const colors = (await readFile(new URL('src/styles/global.css', root), 'utf8')).match(/--color-\w+: #\w+;/g).join(' ');

/** The words in `text` as an element; a text that no longer has them stops the run. */
function mark(text, words, tag) {
  if (!text.includes(words)) throw new Error(`"${words}" is not in "${text}"`);
  return text.replace(words, `<${tag}>${words}</${tag}>`);
}

function html({ label, text, accent, italic, marked }) {
  const line = mark(mark(mark(text, accent, 'b'), italic, 'i'), marked, 'mark').replace('. ', '.<br>');
  return `<!doctype html>
<html lang="id">
<meta charset="utf-8">
<style>
${fonts.join('\n')}
:root { ${colors} }
body { margin: 0; height: 630px; padding: 0 84px; box-sizing: border-box; display: flex; flex-direction: column;
  justify-content: center; background: var(--color-paper); color: var(--color-ink) }
p { margin: 0; white-space: nowrap }
.label { font: 700 21px/1.5 SpaceMono; letter-spacing: 0.14em; color: var(--color-cobalt) }
.text { margin-top: 20px; font: 600 64px/1.22 Fraunces; letter-spacing: -0.02em }
b { font-weight: inherit; font-style: italic; color: var(--color-cobalt) }
mark { color: inherit; padding: 0 0.04em; background: linear-gradient(transparent 42%, var(--color-lime) 42% 88%, transparent 88%) }
</style>
<p class="label">${label}</p>
<p class="text">${line}</p>
</html>`;
}

const outDir = new URL('public/og/', root);
await mkdir(outDir, { recursive: true });
const browser = await chromium.launch();
try {
  // Everything is in the page itself, so whatever it would ask for is a mistake.
  const context = await browser.newContext({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1, offline: true });
  await context.route('**/*', (route) => {
    console.error(`blocked: ${route.request().url()}`);
    process.exitCode = 1;
    return route.abort();
  });
  const page = await context.newPage();
  for (const card of CARDS) {
    await page.setContent(html(card));
    await page.evaluate(async () => {
      const loaded = await Promise.all([...document.fonts].map((font) => font.load()));
      if (loaded.length !== 3) throw new Error('a font is missing');
    });
    await writeFile(new URL(card.file, outDir), await page.screenshot());
    console.log(`drew ${card.file}`);
  }
} finally {
  await browser.close();
}
