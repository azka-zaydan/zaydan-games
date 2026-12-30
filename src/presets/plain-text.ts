const NAMED: Readonly<Record<string, string>> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' };

const ATTRIBUTES = `(?:"[^"]*"|'[^']*'|[^'">])*`;
const COMMENT = /<!--[\s\S]*?-->/g;
const CODE = new RegExp(`<(script|style)\\b${ATTRIBUTES}>[\\s\\S]*?</\\1\\s*>`, 'gi');
// Lines and blocks are apart on a page, so their texts must not run together.
const BREAK = new RegExp(`</?(?:br|p|div|li|td|th)\\b${ATTRIBUTES}>`, 'gi');
const TAG = new RegExp(`</?[a-z]${ATTRIBUTES}>`, 'gi');
const ENTITY = /&(?:#(\d+)|#x([\da-f]+)|([a-z]+));/gi;

/** The text of a piece of HTML, for the script, which has no browser: scripts, styles and tags removed, entities decoded, spaces collapsed. */
export function plainText(html: string): string {
  return html
    .replace(COMMENT, '')
    .replace(CODE, '')
    .replace(BREAK, ' ')
    .replace(TAG, '')
    .replace(ENTITY, decode)
    .replace(/\s+/g, ' ')
    .trim();
}

/** What an entity stands for; one that is not known stays as it is. */
function decode(entity: string, decimal?: string, hex?: string, name?: string): string {
  if (name !== undefined) return Object.hasOwn(NAMED, name) ? NAMED[name] : entity;
  const code = decimal !== undefined ? parseInt(decimal, 10) : parseInt(hex ?? '', 16);
  return code <= 0x10ffff ? String.fromCodePoint(code) : entity;
}
