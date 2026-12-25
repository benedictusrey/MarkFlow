import { expect, it } from 'vitest';
import { readability } from './insights';

it('gives the Flesch figures of a known sentence', () => {
  const r = readability('The cat sat on the mat.')!;
  expect(r.sentences).toBe(1);
  expect(r.ease).toBeCloseTo(116.145, 3);
  expect(r.grade).toBeCloseTo(-1.45, 3);
});

it('measures the prose only', () => {
  const plain = readability('The cat sat on the mat.');
  const rich = '---\ntitle: Internationalisation\n---\n# Extraordinary considerations\n\n```js\nconst incomprehensible = 1;\n```\n\nThe **cat** [sat](https://example.com/a) on the mat.\n\n| Incomprehensible | Table |\n| --- | --- |\n';
  expect(readability(rich)).toEqual(plain);
});

it('counts list items as sentences, and has nothing to say about an empty document', () => {
  expect(readability('- One thing\n- [ ] Two things\n')!.sentences).toBe(2);
  expect(readability('')).toBeNull();
  expect(readability('# Only a heading\n\n```\ncode\n```\n')).toBeNull();
});
