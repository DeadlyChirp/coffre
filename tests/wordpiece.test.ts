import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { WordPiece } from '../src/core/model/wordpiece.ts';
import { windows } from '../src/core/model/classify.ts';

const vocab = new URL('../models/rampart/vocab.txt', import.meta.url);
const cases = JSON.parse(readFileSync(new URL('./fixtures/wordpiece.json', import.meta.url), 'utf8')) as { text: string; ids: number[] }[];

// The vocabulary is downloaded by scripts/fetch-assets.mjs, not committed.
describe.skipIf(!existsSync(vocab))('WordPiece', () => {
  const wp = new WordPiece(existsSync(vocab) ? readFileSync(vocab, 'utf8') : '[CLS]\n[SEP]\n[UNK]');
  it('gives the same ids as Hugging Face tokenizers', () => {
    for (const c of cases) expect(wp.encode(c.text).map((t) => t.id), c.text.slice(0, 40)).toEqual(c.ids);
  });
  it('keeps offsets that point at the right letters', () => {
    const text = 'Mme Lefèvre, née Öztürk';
    const words = wp.encode(text).filter((t) => t.head).map((t) => text.slice(t.start, t.end)[0]);
    expect(words).toEqual(['M', 'L', ',', 'n', 'Ö']);
    for (const t of wp.encode(text)) expect(t.end).toBeGreaterThan(t.start);
  });
  it('windows cover every token once and never cut a word', () => {
    const text = cases.map((c) => c.text).join('\n');
    const tokens = wp.encode(text);
    const parts = windows(tokens, text, 64);
    expect(parts.flat()).toEqual(tokens);
    for (const p of parts) expect(p[0]!.head).toBe(true);
  });
});
