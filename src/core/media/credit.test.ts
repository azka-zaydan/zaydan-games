import { describe, expect, it } from 'vitest';
import { deepFreeze } from '../test-support';
import { creditParts, creditPieces, uniqueCredits } from './credit';

const credit = deepFreeze({
  title: 'Rendang',
  author: 'Ani',
  license: 'CC BY-SA 4.0',
  licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/',
  source: 'https://commons.wikimedia.org/wiki/File:Rendang.jpg',
});

describe('creditParts', () => {
  it('gives the line with the author', () => {
    expect(creditParts(credit)).toStrictEqual({
      key: 'credit.line',
      params: { title: 'Rendang', author: 'Ani', license: 'CC BY-SA 4.0' },
    });
  });
  it('picks the line without an author when there is none', () => {
    expect(creditParts({ ...credit, author: '' })).toStrictEqual({
      key: 'credit.line.noAuthor',
      params: { title: 'Rendang', author: '', license: 'CC BY-SA 4.0' },
    });
  });
});

describe('creditPieces', () => {
  const line = '"{title}" oleh {author}, {license}, via Commons';

  it('splits the line around the title and the licence, each with its link', () => {
    expect(creditPieces(line, credit)).toStrictEqual([
      { kind: 'text', text: '"' },
      { kind: 'title', text: 'Rendang', href: credit.source },
      { kind: 'text', text: '" oleh Ani, ' },
      { kind: 'license', text: 'CC BY-SA 4.0', href: credit.licenseUrl },
      { kind: 'text', text: ', via Commons' },
    ]);
  });
  it('gives a licence without a link as text', () => {
    const { licenseUrl: _, ...unlinked } = credit;
    expect(creditPieces('{license}', unlinked)).toStrictEqual([{ kind: 'text', text: 'CC BY-SA 4.0' }]);
  });
  it('leaves out pieces with nothing in them', () => {
    expect(creditPieces('{title}{license}', credit).map(({ kind }) => kind)).toEqual(['title', 'license']);
  });
  it('takes a placeholder inside a value as the text it is', () => {
    const odd = { ...credit, title: '{license}', author: '{title} $& {license}' };
    expect(creditPieces(line, odd).map(({ text }) => text)).toEqual([
      '"',
      '{license}',
      '" oleh {title} $& {license}, ',
      'CC BY-SA 4.0',
      ', via Commons',
    ]);
  });
});

describe('uniqueCredits', () => {
  const other = deepFreeze({ ...credit, title: 'Sate', source: 'https://commons.wikimedia.org/wiki/File:Sate.jpg' });

  it('leaves out pictures without a credit', () => {
    expect(uniqueCredits([])).toEqual([]);
    expect(uniqueCredits([null, credit, null])).toEqual([credit]);
  });
  it('gives the credit of a picture that came up twice once', () => {
    expect(uniqueCredits([credit, credit])).toEqual([credit]);
  });
  it('takes two stored copies from one source as the same picture', () => {
    expect(uniqueCredits([credit, { ...credit, title: 'Rendang Padang' }])).toEqual([credit]);
  });
  it('keeps the order in which they first came', () => {
    expect(uniqueCredits([other, credit, other])).toEqual([other, credit]);
  });
});
