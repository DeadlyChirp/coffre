import type { Kind, Span } from '../types.ts';
import type { Token, WordPiece } from './wordpiece.ts';

/** Runs the network on one window. Returns the logits, row by row (tokens x labels). */
export type Infer = (ids: number[]) => Promise<Float32Array>;

/** Rampart labels to ours. Town, region and postcode only count next to a street (see `address`). */
const KIND: Record<string, Kind> = {
  GIVEN_NAME: 'PERSONNE',
  SURNAME: 'PERSONNE',
  EMAIL: 'EMAIL',
  PHONE: 'TELEPHONE',
  TAX_ID: 'IDENTIFIANT',
  BANK_ACCOUNT: 'IDENTIFIANT',
  ROUTING_NUMBER: 'IDENTIFIANT',
  GOVERNMENT_ID: 'IDENTIFIANT',
  PASSPORT: 'IDENTIFIANT',
  DRIVERS_LICENSE: 'IDENTIFIANT',
  BUILDING_NUMBER: 'ADRESSE',
  STREET_NAME: 'ADRESSE',
  SECONDARY_ADDRESS: 'ADRESSE',
  CITY: 'ADRESSE',
  STATE: 'ADRESSE',
  ZIP_CODE: 'ADRESSE',
};
const COARSE = new Set(['CITY', 'STATE', 'ZIP_CODE']);

export interface Options {
  /** A word is personal when 1 - P(O) reaches this. Chosen on the training split, see scripts/tune.mjs. */
  floor: number;
  /** Longest window, special tokens excluded. */
  window: number;
}
export const DEFAULTS: Options = { floor: 0.2, window: 200 };

/** One word of the text with its best label and the probability that it is personal. */
export interface Word {
  start: number;
  end: number;
  label: string;
  score: number;
}

/** Cuts the token list into windows, at a line break when there is one. */
export function windows(tokens: Token[], text: string, size: number): Token[][] {
  const out: Token[][] = [];
  let from = 0;
  while (from < tokens.length) {
    let to = Math.min(tokens.length, from + size);
    if (to < tokens.length) {
      let cut = -1;
      for (let i = to; i > from + size / 3; i--) {
        if (text.slice(tokens[i - 1]!.end, tokens[i]!.start).includes('\n')) {
          cut = i;
          break;
        }
      }
      if (cut < 0) {
        cut = to;
        while (cut > from + 1 && !tokens[cut]!.head) cut--;
      }
      to = cut;
    }
    out.push(tokens.slice(from, to));
    from = to;
  }
  return out;
}

export class Classifier {
  private readonly wp: WordPiece;
  private readonly labels: string[];
  private readonly infer: Infer;
  readonly options: Options;

  constructor(wp: WordPiece, labels: string[], infer: Infer, options: Options = DEFAULTS) {
    this.wp = wp;
    this.labels = labels;
    this.infer = infer;
    this.options = options;
  }

  tokens(text: string): Token[] {
    return this.wp.encode(text);
  }

  /** Personal spans of a text. `onWindow` fires as soon as a window has been read. */
  async run(text: string, onWindow?: (spans: Span[], readUpTo: number) => void | Promise<void>): Promise<Span[]> {
    const words: Word[] = [];
    for (const win of windows(this.tokens(text), text, this.options.window)) {
      words.push(...(await this.read(win)));
      await onWindow?.(toSpans(words, text, this.options.floor), win[win.length - 1]!.end);
    }
    return toSpans(words, text, this.options.floor);
  }

  /** Every word with its score, before any threshold. The tuning script starts from here. */
  async read(win: Token[]): Promise<Word[]> {
    return this.words(win, await this.infer([this.wp.cls, ...win.map((t) => t.id), this.wp.sep]));
  }

  private words(win: Token[], logits: Float32Array): Word[] {
    const n = this.labels.length;
    const out: Word[] = [];
    let sums: Map<string, number> = new Map();
    let current: Word | null = null;
    const close = () => {
      if (!current) return;
      let best = 'O';
      let top = 0;
      for (const [label, p] of sums) if (p > top) [best, top] = [label, p];
      current.label = best;
      out.push(current);
    };
    win.forEach((token, i) => {
      const row = (i + 1) * n; // row 0 is [CLS]
      let max = -Infinity;
      for (let k = 0; k < n; k++) max = Math.max(max, logits[row + k]!);
      let total = 0;
      const p = new Array<number>(n);
      for (let k = 0; k < n; k++) total += p[k] = Math.exp(logits[row + k]! - max);
      if (token.head) {
        close();
        sums = new Map();
        current = { start: token.start, end: token.end, label: 'O', score: 0 };
      }
      current!.end = token.end;
      current!.score = Math.max(current!.score, 1 - p[0]! / total);
      for (let k = 1; k < n; k++) {
        const label = this.labels[k]!.slice(2);
        sums.set(label, (sums.get(label) ?? 0) + p[k]! / total);
      }
    });
    close();
    return out;
  }
}

/** Keeps the words above the floor and joins neighbours of the same kind into one span. */
export function toSpans(words: Word[], text: string, floor: number): Span[] {
  const groups: { kind: Kind; words: Word[] }[] = [];
  for (const word of words) {
    if (word.score < floor) continue;
    const kind = KIND[word.label];
    if (!kind) continue;
    const last = groups[groups.length - 1];
    const gap = last ? text.slice(last.words[last.words.length - 1]!.end, word.start) : '';
    const glue = kind === 'ADRESSE' ? /^(?!\s*\n\s*\n)[\s,]{0,3}$/ : /^[ \u00a0\u202f]?[-'’./]?[ \u00a0\u202f]?$/;
    if (last && last.kind === kind && glue.test(gap)) last.words.push(word);
    else groups.push({ kind, words: [word] });
  }
  return groups
    .filter((g) => g.kind !== 'ADRESSE' || g.words.some((w) => !COARSE.has(w.label)))
    .filter((g) => /[\p{L}\p{N}]/u.test(text.slice(g.words[0]!.start, g.words[g.words.length - 1]!.end)))
    .map((g) => ({
      start: g.words[0]!.start,
      end: g.words[g.words.length - 1]!.end,
      kind: g.kind,
      source: 'model' as const,
      why: [...new Set(g.words.map((w) => w.label))].join('+'),
      score: Math.max(...g.words.map((w) => w.score)),
    }));
}
