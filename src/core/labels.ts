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
  for (const m of text.matchAll(/\[([A-Z]+)_(\d+)/g)) {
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

export function apply(text: string, items: Item[]): string {
  let out = '';
  let at = 0;
  for (const it of items) {
    out += text.slice(at, it.start) + `[${it.label}]`;
    at = it.end;
  }
  return out + text.slice(at);
}
