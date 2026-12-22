import type { Item, Kind, Span } from './types.ts';

const plain = (s: string) => s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
const PARTICLES = new Set(['de', 'du', 'des', 'la', 'le', 'van', 'von', 'el', 'ben', 'd', 'l', 'da', 'di']);

export interface Masked {
  text: string;
  items: Item[];
  /** Label without brackets to original value. Lives in memory only. */
  table: Map<string, string>;
}

interface Person {
  first: string[];
  last: string[];
  /** The fullest form seen, as written. */
  full: string;
  firstText: string;
  lastText: string;
  at: number;
}

const words = (s: string) => s.split(/[^\p{L}\p{M}\p{N}'’-]+/u).filter(Boolean);
const keys = (s: string) => words(s).map(plain).filter((w) => !PARTICLES.has(w));
const caps = (w: string) => w.length > 1 && w === w.toUpperCase() && w !== w.toLowerCase();

/** « Claire Morel » or « MOREL Claire »: the capitals say which word is the surname, else it is the last one. */
function split(full: string): { firstText: string; lastText: string } {
  const w = words(full);
  const upper = w.filter(caps);
  if (upper.length && upper.length < w.length) {
    return { lastText: upper.join(' '), firstText: w.filter((x) => !caps(x)).join(' ') };
  }
  let cut = w.length - 1;
  while (cut > 1 && PARTICLES.has(plain(w[cut - 1]!))) cut--;
  return { firstText: w.slice(0, cut).join(' '), lastText: w.slice(cut).join(' ') };
}

const within = (a: string[], b: string[]) => a.length > 0 && a.every((x) => b.includes(x));

/**
 * Gives every item a stable label. Two mentions of the same person share a number:
 * « Claire Morel » is PERSONNE_1, « Mme Morel » is PERSONNE_1_NOM. When two people carry the
 * same surname, « Mme Morel » is ambiguous and gets its own number instead of a wrong one.
 */
export function label(text: string, spans: Span[]): Masked {
  const people: Person[] = [];
  const mentions = spans
    .filter((s) => s.kind === 'PERSONNE')
    .map((s) => ({ s, value: text.slice(s.start, s.end), k: keys(text.slice(s.start, s.end)) }));
  const owner = new Map<Span, Person>();

  // Full names first, so that a lone surname can find its person even when it comes earlier.
  for (const m of [...mentions].sort((a, b) => Number(b.k.length > 1) - Number(a.k.length > 1) || a.s.start - b.s.start)) {
    const same = people.filter((p) => within(m.k, [...p.first, ...p.last]) || within([...p.first, ...p.last], m.k));
    let person = same.length === 1 ? same[0]! : same.find((p) => p.first.length === 0 && within(m.k, p.last));
    if (!person) {
      const { firstText, lastText } = m.k.length > 1 ? split(m.value) : { firstText: '', lastText: m.value };
      person = { firstText, lastText, first: keys(firstText), last: keys(lastText), full: m.value, at: m.s.start };
      people.push(person);
    }
    person.at = Math.min(person.at, m.s.start);
    owner.set(m.s, person);
  }
  people.sort((a, b) => a.at - b.at);

  // Never reuse a label the document already contains as plain text.
  const base = new Map<Kind, number>();
  for (const m of text.matchAll(/\[([A-ZÉ]+)_(\d+)/g)) {
    const kind = m[1] as Kind;
    base.set(kind, Math.max(base.get(kind) ?? 0, Number(m[2])));
  }

  const table = new Map<string, string>();
  people.forEach((p, i) => {
    const name = `PERSONNE_${(base.get('PERSONNE') ?? 0) + i + 1}`;
    table.set(name, p.full);
    if (p.first.length) {
      table.set(`${name}_NOM`, p.lastText);
      table.set(`${name}_PRENOM`, p.firstText);
    }
  });

  const seen = new Map<string, string>();
  const count = new Map<Kind, number>(base);
  const items: Item[] = spans.map((s) => {
    const value = text.slice(s.start, s.end);
    if (s.kind === 'PERSONNE') {
      const p = owner.get(s)!;
      const name = `PERSONNE_${(base.get('PERSONNE') ?? 0) + people.indexOf(p) + 1}`;
      const k = keys(value);
      const form = !p.first.length ? '' : k.every((x) => p.last.includes(x)) ? '_NOM' : k.every((x) => p.first.includes(x)) ? '_PRENOM' : '';
      return { ...s, text: value, label: name + form };
    }
    const key = `${s.kind}:${plain(value).replace(/[^\p{L}\p{N}@]/gu, '')}`;
    let name = seen.get(key);
    if (!name) {
      const n = (count.get(s.kind) ?? 0) + 1;
      count.set(s.kind, n);
      name = `${s.kind}_${n}`;
      seen.set(key, name);
      table.set(name, value);
    }
    return { ...s, text: value, label: name };
  });

  return { text: apply(text, items), items, table };
}

interface Place {
  start: number;
  end: number;
}

/** What is left of a place once the bars already there are taken away. */
function uncovered(text: string, place: Place, items: Item[]): Place[] {
  const over = items.filter((k) => k.start < place.end && place.start < k.end).sort((a, b) => a.start - b.start);
  if (!over.length) return [place];
  const out: Place[] = [];
  let at = place.start;
  for (const next of [...over, { start: place.end, end: place.end }]) {
    let start = at;
    let end = Math.min(next.start, place.end);
    while (start < end && !/[\p{L}\p{N}]/u.test(text[start]!)) start++;
    while (end > start && !/[\p{L}\p{N}]/u.test(text[end - 1]!)) end--;
    if (end > start) out.push({ start, end });
    at = Math.max(at, next.end);
  }
  return out;
}

/**
 * The labels of one document. A label is given once and never changes while the document is open:
 * an answer written for the first copy must still come back with the right names after a late mask.
 * Words masked by hand are numbered apart, after everything else, and an undone word keeps its label.
 */
export class LabelBook {
  readonly text: string;
  private readonly found: Item[];
  private readonly table: Map<string, string>;
  private readonly given = new Map<string, string>();
  private readonly hand: string[] = [];
  private last = 0;

  constructor(text: string, spans: Span[]) {
    const first = label(text, spans);
    this.text = text;
    this.found = first.items;
    this.table = first.table;
    for (const m of text.matchAll(/\[MASQUÉ_(\d+)/g)) this.last = Math.max(this.last, Number(m[1]));
  }

  get masked(): Masked {
    const items = [...this.found];
    for (const value of this.hand) {
      for (const place of this.places(value)) {
        for (const { start, end } of uncovered(this.text, place, items)) {
          const text = this.text.slice(start, end);
          items.push({ start, end, kind: 'MASQUÉ', source: 'hand', why: 'hand', text, label: this.name(text) });
        }
      }
    }
    items.sort((a, b) => a.start - b.start);
    return { text: apply(this.text, items), items, table: this.table };
  }

  /** Masks a word everywhere. Returns the number of new bars. */
  mask(value: string): number | 'missing' | 'already' {
    if (!this.places(value).length) return 'missing';
    if (this.hand.includes(value)) return 'already';
    const before = this.masked.items.length;
    this.hand.push(value);
    const added = this.masked.items.length - before;
    if (added) return added;
    this.hand.pop();
    return 'already';
  }

  unmask(value: string): void {
    const at = this.hand.indexOf(value);
    if (at >= 0) this.hand.splice(at, 1);
  }

  private name(text: string): string {
    const key = plain(text);
    let name = this.given.get(key);
    if (!name) {
      name = `MASQUÉ_${++this.last}`;
      this.given.set(key, name);
      this.table.set(name, text);
    }
    return name;
  }

  /** Every place where the word stands on its own, whatever its capitals. */
  private places(value: string): Place[] {
    const re = new RegExp(`(?<![\\p{L}\\p{N}])${value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'giu');
    return [...this.text.matchAll(re)].map((m) => ({ start: m.index, end: m.index + m[0].length }));
  }
}

export function apply(text: string, items: Item[]): string {
  let out = '';
  let at = 0;
  for (const it of items) {
    out += text.slice(at, it.start) + `[${it.label}]`;
    at = it.end;
  }
  return out + text.slice(at);
}
