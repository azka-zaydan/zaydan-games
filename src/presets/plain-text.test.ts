import { describe, expect, it } from 'vitest';
import { plainText } from './plain-text';

describe('plainText', () => {
  it.each([
    ['a link', '<a href="x">Nama</a>', 'Nama'],
    ['nested tags', '<div><b>Nama <i>Orang</i></b></div>', 'Nama Orang'],
    ['a tag with > in an attribute', '<a title="a > b" href=\'c>d\'>Nama</a>', 'Nama'],
    ['a script', 'Nama<script type="x">alert("<b>")</script>', 'Nama'],
    ['a style', '<style>\n.a > b { color: red }\n</style>Nama', 'Nama'],
    ['a comment', 'Na<!-- <b> bukan --></b>ma', 'Nama'],
    ['line breaks and runs of spaces', '  Nama\n\n  Orang\t ', 'Nama Orang'],
    ['inline tags, without a space', 'Na<b>ma</b>', 'Nama'],
    ['lines and blocks, with a space', '<p>satu</p><p>dua<br>tiga</p>', 'satu dua tiga'],
    ['the common entities', '&lt;a&gt; &amp; &quot;b&quot; &#039;c&#x27; d&nbsp;e', '<a> & "b" \'c\' d e'],
    ['other numeric entities', '&#233;&#xE9;&#128512;', 'éé😀'],
    ['an entity once only', '&amp;lt;', '&lt;'],
    ['what is no entity, as it is', 'AT&T &tidakada; &#99999999; 1 < 2', 'AT&T &tidakada; &#99999999; 1 < 2'],
    ['nothing', '', ''],
  ])('reads %s', (_, html, text) => {
    expect(plainText(html)).toBe(text);
  });
});
