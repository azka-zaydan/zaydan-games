import { describe, expect, it } from 'vitest';
import { deepFreeze } from '../test-support';
import { creditParts, uniqueCredits } from './credit';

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
