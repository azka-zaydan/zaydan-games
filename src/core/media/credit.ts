import type { Credit } from './types';

/** The dictionary key and the values for the line that names a picture's maker. */
export type CreditParts = {
  key: 'credit.line' | 'credit.line.noAuthor';
  params: { title: string; author: string; license: string };
};

export function creditParts(credit: Credit): CreditParts {
  const { title, author, license } = credit;
  return { key: author === '' ? 'credit.line.noAuthor' : 'credit.line', params: { title, author, license } };
}

/** A part of the line that credits a picture; one with an `href` is a link. */
export type CreditPiece =
  | { kind: 'text'; text: string }
  | { kind: 'title' | 'license'; text: string; href: string };

/**
 * `line` with the values of `credit` in the place of `{title}`, `{author}` and `{license}`, in pieces, so that the
 * title and the licence can be links. It is split before anything is filled in: an author's name can hold any text,
 * that of a placeholder too.
 */
export function creditPieces(line: string, credit: Credit): CreditPiece[] {
  const { title, author, license, licenseUrl, source } = credit;
  return line
    .split(/(\{title\}|\{license\})/)
    .map((part): CreditPiece => {
      if (part === '{title}') return { kind: 'title', text: title, href: source };
      if (part !== '{license}') return { kind: 'text', text: part.replace('{author}', () => author) };
      return licenseUrl === undefined
        ? { kind: 'text', text: license }
        : { kind: 'license', text: license, href: licenseUrl };
    })
    .filter(({ text }) => text !== '');
}

/** The credits there are, each once: two cards can have copies of the same picture. */
export function uniqueCredits(all: readonly (Credit | null)[]): Credit[] {
  const bySource = new Map<string, Credit>();
  for (const credit of all) {
    if (credit !== null && !bySource.has(credit.source)) bySource.set(credit.source, credit);
  }
  return [...bySource.values()];
}
