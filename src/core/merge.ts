import type { Span } from './types.ts';

const WORD = /[\p{L}\p{N}]/u;
const PARTICLE = /^(?:de|du|des|la|le|van|von|el|ben|da|dos|di)$/i;

/** Who is right when two detectors disagree on the same letters. */
function rank(s: Span): number {
  if (s.source === 'hand') return 5;
  if (s.source === 'rule') {
    if (s.check === 'valid') return 4;
    if (s.why === 'civilité' || s.why === 'parenté' || s.why === 'code postal') return 1;
    return s.check === 'invalid' ? 2 : 3;
  }
  return 0;
}

/** Whole words only, no stray punctuation at the edges. */
export function snap(text: string, s: Span): Span | null {
  let { start, end } = s;
  while (start > 0 && WORD.test(text[start]!) && WORD.test(text[start - 1]!)) start--;
  while (end < text.length && WORD.test(text[end - 1]!) && WORD.test(text[end]!)) end++;
  while (start < end && !/[\p{L}\p{N}+(]/u.test(text[start]!)) start++;
  while (end > start && !/[\p{L}\p{N})]/u.test(text[end - 1]!)) end--;
  if (text[end - 1] === ')' && !text.slice(start, end).includes('(')) end--;
  if (text[start] === '(' && !text.slice(start, end).includes(')')) start++;
  return end > start ? { ...s, start, end } : null;
}

/** One list, no overlap, in reading order. */
export function merge(text: string, found: Span[]): Span[] {
  const spans = found
    .map((s) => (s.source === 'model' ? snap(text, s) : s))
    .filter((s): s is Span => s !== null)
    .sort((a, b) => rank(b) - rank(a) || b.end - b.start - (a.end - a.start));

  const kept: Span[] = [];
  const queue = [...spans];
  for (let s = queue.shift(); s; s = queue.shift()) {
    const hit = kept.find((k) => k.start < s.end && s.start < k.end);
    if (!hit) {
      kept.push({ ...s });
      continue;
    }
    if (hit.kind === s.kind && hit.check !== 'valid') {
      // Same thing seen twice: keep the widest reading, unless it runs into another item.
      const start = Math.min(hit.start, s.start);
      const end = Math.max(hit.end, s.end);
      if (!kept.some((k) => k !== hit && k.start < end && start < k.end)) {
        hit.start = start;
        hit.end = end;
        continue;
      }
    }
    // A different thing: the stronger one stays, what sticks out is still personal data.
    for (const [start, end] of [[s.start, hit.start], [hit.end, s.end]] as const) {
      if (end <= start) continue;
      const rest = snapInside(text, { ...s, start, end });
      if (rest) queue.push(rest);
    }
  }
  return glue(text, stretch(text, glue(text, kept.sort((a, b) => a.start - b.start))));
}

/** Trims a leftover without letting it grow back over its neighbour. */
function snapInside(text: string, s: Span): Span | null {
  let { start, end } = s;
  while (start < end && !WORD.test(text[start]!)) start++;
  while (end > start && !WORD.test(text[end - 1]!)) end--;
  return end - start >= 2 ? { ...s, start, end } : null;
}

/** What may follow a street line and still be part of the address. */
const UNIT = /^,?[ \u00a0\u202f]*(?:appartement|appt|apt|app|b[âa]timent|b[âa]t|escalier|esc|[ée]tage|porte|studio|flat|suite|piso|piano|bo[îi]te|BP|CS)\b\.?[ \u00a0\u202f]*[\p{L}\p{N}]{1,6}(?:\/[\p{L}\p{N}]{1,4})?(?![\p{L}\p{N}])/iu;
/** « Margot » followed by « S. Baron ». */
const INITIAL = /^ \p{Lu}\.? \p{Lu}[\p{L}'’-]+/u;

/** Completes an address with its flat number and a first name with an initial and a surname. */
function stretch(text: string, spans: Span[]): Span[] {
  return spans.map((s, i) => {
    const limit = spans[i + 1]?.start ?? text.length;
    let end = s.end;
    const more = s.kind === 'ADRESSE' ? UNIT : s.kind === 'PERSONNE' ? INITIAL : null;
    for (let m = more?.exec(text.slice(end, limit)); m && end - s.end < 40; m = more?.exec(text.slice(end, limit))) end += m[0].length;
    return end === s.end ? s : { ...s, end };
  });
}

/** « Claire » + « Morel », or a street line + the town on the next line, make one item. */
function glue(text: string, spans: Span[]): Span[] {
  const out: Span[] = [];
  for (const s of spans) {
    const last = out[out.length - 1];
    if (last && last.kind === s.kind) {
      const gap = text.slice(last.end, s.start);
      const joins =
        s.kind === 'PERSONNE'
          ? /^[ \u00a0\u202f]?[-'’.]?[ \u00a0\u202f]?$/.test(gap) || (/^ (\p{L}+['’]?) $/u.test(gap) && PARTICLE.test(gap.trim()))
          : s.kind === 'ADRESSE' && /^[ \u00a0\u202f]*,?[ \u00a0\u202f]*\n?[ \u00a0\u202f]*$/.test(gap);
      if (joins) {
        last.end = s.end;
        if (rank(s) > rank(last)) Object.assign(last, { source: s.source, why: s.why, check: s.check, score: s.score });
        continue;
      }
    }
    out.push({ ...s });
  }
  return out;
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * A name found once is masked everywhere, even where neither the rules nor the model saw it.
 * Only capitalised occurrences count: « Petit » the person, not « petit » the adjective.
 */
export function repeat(text: string, spans: Span[]): Span[] {
  const values = new Map<string, Span>();
  for (const s of spans) {
    const value = text.slice(s.start, s.end);
    if (s.kind === 'PERSONNE') {
      for (const part of value.split(/[^\p{L}\p{M}'’-]+/u)) {
        if (part.length >= 3 && /^\p{Lu}/u.test(part) && !PARTICLE.test(part)) {
          values.set(part, s);
          if (part.length >= 4) {
            values.set(part.toUpperCase(), s);
            values.set(part[0] + part.slice(1).toLowerCase(), s);
          }
        }
      }
    } else if (s.kind !== 'ADRESSE' && value.length >= 5) values.set(value, s);
  }
  const extra: Span[] = [];
  for (const [value, from] of values) {
    const re = new RegExp(`(?<![\\p{L}\\p{N}])${escape(value)}(?![\\p{L}\\p{N}])`, 'gu');
    for (const m of text.matchAll(re)) {
      const start = m.index;
      const end = start + value.length;
      if (spans.some((k) => k.start < end && start < k.end)) continue;
      extra.push({ start, end, kind: from.kind, source: 'repeat', why: 'répétition' });
    }
  }
  return extra.length ? merge(text, [...spans, ...extra]) : spans;
}
