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

/** The credits there are, each once: two cards can have copies of the same picture. */
export function uniqueCredits(all: readonly (Credit | null)[]): Credit[] {
  const bySource = new Map<string, Credit>();
  for (const credit of all) {
    if (credit !== null && !bySource.has(credit.source)) bySource.set(credit.source, credit);
  }
  return [...bySource.values()];
}
