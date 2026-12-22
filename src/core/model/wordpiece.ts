/**
 * BERT uncased WordPiece, written out so that every token keeps its offsets in the
 * original text. Offsets are what puts a black bar on the right letters.
 */
export interface Token {
  id: number;
  start: number;
  end: number;
  /** True for the first piece of a word. */
  head: boolean;
}

const MAX_CHARS = 100;
const isSpace = (c: string) => /\s/u.test(c);
/** BERT's own definition: Unicode punctuation, plus the ASCII symbols. « ° » is not in it. */
const isPunct = (c: string) => /[\p{P}$+<=>^`|~]/u.test(c);

export class WordPiece {
  readonly vocab: Map<string, number>;
  readonly cls: number;
  readonly sep: number;
  readonly unk: number;

  constructor(vocabTxt: string) {
    this.vocab = new Map(vocabTxt.split(/\r?\n/).map((piece, i) => [piece, i]));
    this.cls = this.need('[CLS]');
    this.sep = this.need('[SEP]');
    this.unk = this.need('[UNK]');
  }

  private need(piece: string): number {
    const id = this.vocab.get(piece);
    if (id === undefined) throw new Error(`vocabulary has no ${piece}`);
    return id;
  }

  encode(text: string): Token[] {
    const out: Token[] = [];
    // Normalised characters of the current word, each one remembering where it came from.
    let word: { c: string; start: number; end: number }[] = [];
    const flush = () => {
      if (word.length) this.pieces(word, out);
      word = [];
    };
    let i = 0;
    for (const char of text) {
      const start = i;
      i += char.length;
      if (isSpace(char)) {
        flush();
        continue;
      }
      const flat = char.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '');
      if (!flat) {
        // A combining mark on its own belongs to the letter before it.
        const last = word[word.length - 1];
        if (last) last.end = i;
        continue;
      }
      for (const c of flat) {
        if (isPunct(c)) {
          flush();
          word.push({ c, start, end: i });
          flush();
        } else word.push({ c, start, end: i });
      }
    }
    flush();
    return out;
  }

  private pieces(word: { c: string; start: number; end: number }[], out: Token[]): void {
    const first = word[0]!;
    const last = word[word.length - 1]!;
    if (word.length > MAX_CHARS) {
      out.push({ id: this.unk, start: first.start, end: last.end, head: true });
      return;
    }
    const found: Token[] = [];
    let from = 0;
    while (from < word.length) {
      let to = word.length;
      let id: number | undefined;
      for (; to > from; to--) {
        const piece = (from ? '##' : '') + word.slice(from, to).map((x) => x.c).join('');
        id = this.vocab.get(piece);
        if (id !== undefined) break;
      }
      if (id === undefined) {
        out.push({ id: this.unk, start: first.start, end: last.end, head: true });
        return;
      }
      found.push({ id, start: word[from]!.start, end: word[to - 1]!.end, head: from === 0 });
      from = to;
    }
    out.push(...found);
  }
}
