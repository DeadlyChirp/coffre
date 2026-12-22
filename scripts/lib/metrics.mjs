// What counts as personal data in the evaluation, and how a leak is measured.

/** Dataset label to our kind. Everything else is out of scope and listed in OUT. */
export const MAP = {
  name: 'PERSONNE', first_name: 'PERSONNE', last_name: 'PERSONNE',
  street_address: 'ADRESSE', phone_number: 'TELEPHONE', email: 'EMAIL', date_of_birth: 'NAISSANCE',
  iban: 'IBAN', credit_card_number: 'CARTE',
  ssn: 'IDENTIFIANT', passport_number: 'IDENTIFIANT', driver_license_number: 'IDENTIFIANT',
  customer_id: 'IDENTIFIANT', employee_id: 'IDENTIFIANT', bban: 'IDENTIFIANT', bank_routing_number: 'IDENTIFIANT',
};
export const OUT = {
  company: 'organisation, not a person', date: 'not a birth date', time: 'not personal', date_time: 'not personal',
  swift_bic_code: 'identifies a bank', user_name: 'online account', ipv4: 'network', ipv6: 'network', local_latlng: 'coordinates',
  api_key: 'secret', password: 'secret', account_pin: 'secret', credit_card_security_code: 'secret',
};
const NEEDS_DIGIT = new Set(['TELEPHONE', 'NAISSANCE', 'IBAN', 'CARTE', 'IDENTIFIANT']);

const TEMPLATE_NAME = /\b(?:nom|name|pr[ée]nom|b[ée]n[ée]ficiaire|representative)\b/i;

/**
 * Annotations that hold no personal data: a number without a digit (« BBAN »), an e-mail without an @, and
 * template slots (« [Nom du client] », « [Adresse complète] »). They are skipped, and counted in the report.
 * A real value in brackets (« [Rosina Fagotto] ») is kept.
 */
function empty(kind, value) {
  if (NEEDS_DIGIT.has(kind)) return !/\d/.test(value);
  if (kind === 'EMAIL') return !value.includes('@');
  if (!/[[\]]/.test(value)) return false;
  return kind === 'ADRESSE' ? !/\d/.test(value) : TEMPLATE_NAME.test(value);
}

export function goldOf(doc) {
  const keep = [];
  const skip = [];
  let placeholders = 0;
  for (const s of doc.spans) {
    const value = doc.text.slice(s.start, s.end);
    const kind = s.kind ?? MAP[s.label];
    if (kind && empty(kind, value)) {
      placeholders++;
      skip.push(s);
    } else if (kind) keep.push({ ...s, kind });
    else skip.push(s);
  }
  return { keep, skip, placeholders };
}

const isCounted = (c) => /[\p{L}\p{N}]/u.test(c);
const paint = (length, spans) => {
  const map = new Uint8Array(length);
  for (const s of spans) map.fill(1, s.start, s.end);
  return map;
};

export class Score {
  personal = 0; leaked = 0; masked = 0; maskedPersonal = 0; plain = 0; over = 0; placeholders = 0; docs = 0; docsClean = 0;
  kinds = {};

  add(doc, predicted) {
    const { keep, skip, placeholders } = goldOf(doc);
    const gold = paint(doc.text.length, keep);
    const ignored = paint(doc.text.length, skip);
    const pred = paint(doc.text.length, predicted);
    this.docs++;
    this.placeholders += placeholders;
    let leakedHere = 0;
    for (let i = 0; i < doc.text.length; i++) {
      if (!isCounted(doc.text[i])) continue;
      if (gold[i]) {
        this.personal++;
        if (pred[i]) { this.maskedPersonal++; this.masked++; } else { this.leaked++; leakedHere++; }
      } else if (!ignored[i]) {
        this.plain++;
        if (pred[i]) { this.over++; this.masked++; }
      }
    }
    if (!leakedHere) this.docsClean++;
    for (const s of keep) {
      const k = (this.kinds[s.kind] ??= { items: 0, full: 0, partial: 0, chars: 0, leaked: 0 });
      let total = 0;
      let hidden = 0;
      for (let i = s.start; i < s.end; i++) if (isCounted(doc.text[i])) { total++; hidden += pred[i]; }
      k.items++;
      k.chars += total;
      k.leaked += total - hidden;
      if (hidden === total) k.full++;
      else if (hidden) k.partial++;
    }
  }

  result() {
    const r = (x) => Math.round(x * 10000) / 10000;
    return {
      documents: this.docs,
      documentsWithoutLeak: this.docsClean,
      personalCharacters: this.personal,
      leakRate: r(this.leaked / this.personal),
      recall: r(1 - this.leaked / this.personal),
      precision: r(this.maskedPersonal / this.masked),
      overMasking: r(this.over / this.plain),
      byKind: Object.fromEntries(
        Object.entries(this.kinds).sort((a, b) => b[1].items - a[1].items).map(([k, v]) => [
          k, { items: v.items, fullyMasked: v.full, partlyMasked: v.partial, recall: r(v.full / v.items), leakRate: r(v.leaked / v.chars) },
        ]),
      ),
    };
  }
}

/** Small seeded generator (mulberry32) so that a sample is the same on every machine. */
export function sample(rows, size, seed) {
  let a = seed >>> 0;
  const rand = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const idx = rows.map((_, i) => i);
  for (let i = idx.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [idx[i], idx[j]] = [idx[j], idx[i]];
  }
  return idx.slice(0, size).sort((x, y) => x - y).map((i) => rows[i]);
}
