import { describe, expect, it } from 'vitest';
import { exec, make, run } from './editorTestUtil';
import { codeOf, fenceAt, formatJsonBlock, reindentJson, setFenceLanguage } from './codeOps';
import { checkImageUrl, imageAt, insertImageUrl, setImageAlt, setImageWidth } from './imageOps';
import { anchorSlug, classifyLink, editLink, linkAt, unlink } from './linkOps';

describe('image from URL', () => {
  it('accepts only http and https addresses with a host', () => {
    expect(checkImageUrl(' https://example.com/a.png ')).toBe('https://example.com/a.png');
    expect(checkImageUrl('http://example.com/a b.png')).toBe('http://example.com/a%20b.png');
    for (const bad of ['javascript:alert(1)', 'data:image/png;base64,AAAA', 'file:///c:/x.png', 'ftp://x.test/a.png', 'assets/a.png', '//x.test/a.png', 'https://', 'https:///a', '', 'mailto:a@b.c']) {
      expect(checkImageUrl(bad), bad).toBeNull();
    }
  });
  it('writes the image with the caret in its alt text', () => {
    expect(run('a |', insertImageUrl('https://x.test/p.png'))).toBe('a ![|](https://x.test/p.png)');
  });
  it('writes parentheses in the address so they do not end the link', () => {
    expect(exec(make('|'), insertImageUrl('https://x.test/a_(1).png')).state.doc.toString()).toBe('![](https://x.test/a_%281%29.png)');
  });
});

describe('image at the caret', () => {
  it('reads Markdown and HTML images', () => {
    expect(imageAt(make('x ![a cat](pic.png "T") y‸'))).toBeNull();
    const md = make('x ![a cat](pic.png "T")|');
    expect(imageAt(md)).toMatchObject({ alt: 'a cat', src: 'pic.png', html: false });
    const html = make('<img src="pic.png" alt="a cat" width="120">|');
    expect(imageAt(html)).toMatchObject({ alt: 'a cat', src: 'pic.png', width: 120, html: true });
  });
  it('edits the alt text', () => {
    expect(run('![old](p.png|)', setImageAlt('new one'))).toContain('![new one](p.png');
    expect(exec(make('<img src="p.png" alt="old">|'), setImageAlt('say "hi"')).state.doc.toString()).toBe('<img src="p.png" alt="say &quot;hi&quot;">');
  });
  it('resizes through an HTML image, and back to Markdown without a width', () => {
    expect(exec(make('![a cat](pic.png)|'), setImageWidth(300)).state.doc.toString()).toBe('<img src="pic.png" alt="a cat" width="300">');
    expect(exec(make('<img src="pic.png" alt="a cat" width="300">|'), setImageWidth(null)).state.doc.toString()).toBe('![a cat](pic.png)');
    expect(exec(make('![a](p.png)|'), setImageWidth(0)).ok).toBe(false);
  });
  it('declines away from an image', () => {
    expect(exec(make('plain|'), setImageAlt('x')).ok).toBe(false);
  });
});

describe('link at the caret', () => {
  it('reads an inline link', () => {
    const s = make('see [the docs](https://x.test/d) no|w');
    expect(linkAt(make('see [the ‸docs](https://x.test/d) now'))).toMatchObject({ text: 'the docs', url: 'https://x.test/d' });
    expect(linkAt(s)).toBeNull();
  });
  it('edits the text and address, and unlinks to the text', () => {
    expect(exec(make('see [a‸b](x.md) end'), editLink('new', 'https://y.test')).state.doc.toString()).toBe('see [new](https://y.test) end');
    expect(exec(make('see [a‸b](x.md) end'), unlink).state.doc.toString()).toBe('see ab end');
    expect(exec(make('no link‸'), unlink).ok).toBe(false);
  });
  it('sorts targets into web, anchor, file and other', () => {
    expect(classifyLink('https://x.test')).toBe('web');
    expect(classifyLink('mailto:a@b.c')).toBe('web');
    expect(classifyLink('#intro')).toBe('anchor');
    expect(classifyLink('notes/a.md#top')).toBe('file');
    expect(classifyLink('img/a.png')).toBe('file');
    expect(classifyLink('javascript:x')).toBe('other');
    expect(classifyLink('')).toBe('other');
  });
});

describe('code blocks', () => {
  const doc = 'text\n\n```json\n{"a":1,"b":[1,2]}\n```\n\nafter';
  it('finds the fence, its language and its code', () => {
    const s = make(doc.replace('"a"', '"‸a"'));
    expect(fenceAt(s)).toMatchObject({ lang: 'json' });
    expect(codeOf(s)).toBe('{"a":1,"b":[1,2]}');
    expect(fenceAt(make('plain‸'))).toBeNull();
  });
  it('changes the language on the fence line only', () => {
    expect(exec(make(doc.replace('"a"', '"‸a"')), setFenceLanguage('js')).state.doc.toString()).toBe(doc.replace('json', 'js'));
    expect(exec(make('```\ncode‸\n```'), setFenceLanguage('python')).state.doc.toString()).toBe('```python\ncode\n```');
    expect(exec(make('```json\ncode‸\n```'), setFenceLanguage('')).state.doc.toString()).toBe('```\ncode\n```');
  });
  it('formats JSON when the info is json and the code parses', () => {
    const out = exec(make(doc.replace('"a"', '"‸a"')), formatJsonBlock);
    expect(out.ok).toBe(true);
    expect(out.state.doc.toString()).toContain('```json\n{\n  "a": 1,\n  "b": [\n    1,\n    2\n  ]\n}\n```');
    expect(out.transactions).toBe(1);
  });
  it('leaves it alone when the JSON does not parse or the language is another', () => {
    expect(exec(make('```json\n{ nope‸\n```'), formatJsonBlock).ok).toBe(false);
    expect(exec(make('```js\n{"a":1}‸\n```'), formatJsonBlock).ok).toBe(false);
  });
  it('formats without changing the data: key order, long numbers, duplicate keys and escapes stay as written', () => {
    const json = '{"b":1,"2":2,"1":3,"big":12345678901234567890,"a":1.50,"a":2,"s":"x\\u00e9\\n","e":{},"l":[]}';
    const out = exec(make('```json\n' + json + '‸\n```'), formatJsonBlock).state.doc.toString();
    expect(out).toBe('```json\n{\n  "b": 1,\n  "2": 2,\n  "1": 3,\n  "big": 12345678901234567890,\n  "a": 1.50,\n  "a": 2,\n  "s": "x\\u00e9\\n",\n  "e": {},\n  "l": []\n}\n```');
  });
  it('keeps the fence’s indentation on every line', () => {
    const out = exec(make('- item\n\n  ```json\n  {"a":[1]‸}\n  ```'), formatJsonBlock).state.doc.toString();
    expect(out).toBe('- item\n\n  ```json\n  {\n    "a": [\n      1\n    ]\n  }\n  ```');
  });
  it('refuses text that is not JSON, such as a trailing comma or single quotes', () => {
    for (const bad of ['{"a":1,}', "{'a':1}", '{"a":1} x', '[1 2]']) expect(exec(make('```json\n' + bad + '‸\n```'), formatJsonBlock).ok, bad).toBe(false);
  });
});

describe('titles and escapes survive edits', () => {
  it('editing a link keeps its title', () => {
    expect(exec(make('[a](u.md "The title")‸'), editLink('b', 'v.md')).state.doc.toString()).toBe('[b](v.md "The title")');
  });
  it('editing alt text or resizing keeps an image title, both ways', () => {
    expect(exec(make('![a](p.png "Cap")‸'), setImageAlt('b')).state.doc.toString()).toBe('![b](p.png "Cap")');
    const html = exec(make('![a](p.png "Cap")‸'), setImageWidth(300)).state.doc.toString();
    expect(html).toBe('<img src="p.png" alt="a" title="Cap" width="300">');
    expect(exec(make(html + '‸'), setImageWidth(null)).state.doc.toString()).toBe('![a](p.png "Cap")');
  });
  it('a malformed percent escape in an anchor is taken as written', () => {
    expect(anchorSlug('#100%')).toBe('100%');
    expect(anchorSlug('#a%20b')).toBe('a b');
  });
});

describe('image titles with quotes and ampersands', () => {
  it('an HTML image title is decoded once and escaped once', () => {
    const src = '<img src="p.png" alt="a" title="say &quot;hi&quot; &amp; bye">‸';
    expect(exec(make(src), setImageAlt('b')).state.doc.toString()).toBe('<img src="p.png" alt="b" title="say &quot;hi&quot; &amp; bye">');
    expect(exec(make(src), setImageWidth(200)).state.doc.toString()).toBe('<img src="p.png" alt="a" title="say &quot;hi&quot; &amp; bye" width="200">');
  });
});

describe('Format JSON on large and deep input', () => {
  it('formats about 1 MB quickly', () => {
    const item = '{"id":12345678901234567890,"name":"abc def","tags":["a","b",null,true,1.5e3]}';
    const src = '[' + Array(14000).fill(item).join(',') + ']';
    expect(src.length).toBeGreaterThan(1_000_000);
    const t0 = performance.now();
    const out = reindentJson(src);
    expect(performance.now() - t0).toBeLessThan(2000);
    expect(out).toContain('12345678901234567890');
  });
  it('declines 1000-deep nesting without throwing', () => {
    expect(reindentJson('['.repeat(1000) + ']'.repeat(1000))).toBeNull();
    expect(reindentJson('['.repeat(100) + ']'.repeat(100))).not.toBeNull();
    expect(reindentJson('['.repeat(512) + ']'.repeat(512))).not.toBeNull();
  });
  it('declines unbalanced or mismatched brackets, however they are arranged', () => {
    expect(reindentJson(']'.repeat(10000) + '['.repeat(10513))).toBeNull();
    expect(reindentJson(']' + '[]')).toBeNull();
    expect(reindentJson('[}')).toBeNull();
    expect(reindentJson('{"a":1]')).toBeNull();
  });
});
