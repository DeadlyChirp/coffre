import type { Kind, Span } from '../types.ts';
import { IBAN_LENGTH, iban, luhn, nir, rib, siret } from './checksums.ts';

/** Space, no-break space, narrow no-break space. Never a line break. */
const S = '[ \\u00a0\\u202f]';
const UP = 'A-ZÀ-ÖØ-ÞŒŸ';
const LOW = 'a-zß-öø-ÿœ';
const WORD = `[${UP}][${UP}${LOW}'’-]*`;

const MONTHS =
  '(?:janvier|février|fevrier|mars|avril|mai|juin|juillet|août|aout|septembre|octobre|novembre|décembre|decembre)';
const DATE = `(?:\\d{1,2}(?:er)?${S}+(?:${MONTHS}|[A-Za-z]{3,9}\\.?)${S}+\\d{4}|\\d{1,2}[/.-]\\d{1,2}[/.-]\\d{2,4}|\\d{4}-\\d{2}-\\d{2})`;

type Found = Omit<Span, 'source'>;
type Rule = (text: string) => Found[];

/** Runs a regex and hands each match over with the offsets of its `v` group (or of the whole match). */
function scan(text: string, pattern: RegExp, make: (value: string, m: RegExpExecArray) => Omit<Found, 'start' | 'end'> | null): Found[] {
  const re = new RegExp(pattern.source, [...new Set(pattern.flags + 'gd')].join(''));
  const out: Found[] = [];
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (m[0] === '') {
      re.lastIndex++;
      continue;
    }
    const value = m.groups?.['v'] ?? m[0];
    const made = make(value, m);
    if (!made) continue;
    const [start, end] = m.groups?.['v'] !== undefined ? m.indices!.groups!['v']! : m.indices![0]!;
    out.push({ start, end, ...made });
  }
  return out;
}

/** Does one of these words appear shortly before the match, on the same or the previous line? */
const near = (m: RegExpExecArray, words: RegExp, reach = 60) => words.test(m.input.slice(Math.max(0, m.index - reach), m.index));

const nirRule: Rule = (text) =>
  scan(
    text,
    new RegExp(`(?<![\\w])[12]${S}?\\d{2}${S}?\\d{2}${S}?(?:\\d{2}|2[ABab])${S}?\\d{3}${S}?\\d{3}(?:${S}?\\d{2})?(?![\\w])`),
    (value, m) => {
      const valid = nir(value);
      const context = near(m, /s[ée]cu|social|nir|insee|immatricul/i, 80);
      if (!valid && !context) return null;
      const full = value.replace(/\s/g, '').length === 15;
      return { kind: 'NIR', why: 'nir', ...(full ? { check: valid ? 'valid' : 'invalid' } : {}) } as Found;
    },
  );

const ibanRule: Rule = (text) => {
  const out: Found[] = [];
  const re = new RegExp(`(?<![A-Za-z0-9])[A-Z]{2}\\d{2}(?:${S}?[A-Z0-9]){11,30}`, 'g');
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const country = m[0].slice(0, 2);
    const length = IBAN_LENGTH[country];
    // The greedy match may have swallowed the next word: cut at the national length.
    let end = 0;
    if (length !== undefined) {
      let count = 0;
      for (const c of m[0]) {
        if (count === length) break;
        end += 1;
        if (!/\s/.test(c)) count += 1;
      }
      if (count < length && !near(m, /iban|compte/i)) continue;
    } else if (near(m, /iban/i)) end = m[0].length;
    else continue;
    out.push({ start: m.index, end: m.index + end, kind: 'IBAN', why: 'iban', check: iban(m[0].slice(0, end)) ? 'valid' : 'invalid' });
    re.lastIndex = m.index + end;
  }
  return out;
};

/** The older French account number, still printed on bank slips next to the IBAN. */
const ribRule: Rule = (text) =>
  scan(text, new RegExp(`(?<![\\w])\\d{5}${S}?\\d{5}${S}?[A-Z0-9]{11}${S}?\\d{2}(?![\\w])`), (value, m) => {
    const valid = rib(value);
    if (!valid && !near(m, /\b(?:rib|bban|compte)\b/i)) return null;
    return { kind: 'IBAN', why: 'rib', check: valid ? 'valid' : 'invalid' };
  });

const cardRule: Rule = (text) =>
  scan(text, new RegExp(`(?<![\\w+])\\d{4}(?:[ \\u00a0\\u202f-]?\\d{4}){2}[ \\u00a0\\u202f-]?\\d{3,4}(?![\\w])`), (value, m) => {
    const valid = /^[2-6]/.test(value) && luhn(value);
    // Four groups of four digits are a card number, even mistyped.
    const grouped = /^\d{4}([ \u00a0\u202f-])\d{4}\1\d{4}\1\d{4}$/.test(value);
    if (!valid && !grouped && !near(m, /carte|card|visa|mastercard|cb\b/i)) return null;
    return { kind: 'CARTE', why: 'carte', check: valid ? 'valid' : 'invalid' };
  });

const siretRule: Rule = (text) => [
  ...scan(text, new RegExp(`(?<![\\w])\\d{3}${S}?\\d{3}${S}?\\d{3}${S}?\\d{5}(?![\\w])`), (value, m) => {
    const valid = siret(value);
    if (!valid && !near(m, /siret/i, 30)) return null;
    return { kind: 'SIRET', why: 'siret', check: valid ? 'valid' : 'invalid' };
  }),
  ...scan(text, new RegExp(`(?<![\\w])\\d{3}${S}?\\d{3}${S}?\\d{3}(?![\\w]|${S}\\d)`), (value, m) =>
    near(m, /siren|rcs/i, 40) ? { kind: 'SIRET', why: 'siren', check: luhn(value) ? 'valid' : 'invalid' } : null,
  ),
];

const phoneRule: Rule = (text) => [
  ...scan(text, new RegExp(`(?<![\\w+])(?:(?:\\+|00)33${S}?(?:\\(0\\))?|0)${S}?[1-9](?:[ \\u00a0\\u202f.-]?\\d{2}){4}(?![\\w])`), () => ({
    kind: 'TELEPHONE',
    why: 'telephone',
  })),
  // Any other layout, when the word is there: « Tél. : (04378) 544183 ».
  ...scan(text, /(?:t[ée]l(?:[ée]phone)?|phone|portable|mobile|fax)\b\.?[^\S\n]*(?:n[°o]\.?[^\S\n]*)?:?[^\S\n]*(?<v>[(+]?\d[\d ().\u00a0\u202f/-]{6,18}\d)(?![\w])/i, () => ({
    kind: 'TELEPHONE',
    why: 'telephone',
  })),
  ...scan(text, /(?<![\w+])\+\d{1,3}(?:[ \u00a0\u202f.-]?\(?\d{1,4}\)?){2,6}(?![\w])/, (value) => {
    const n = value.replace(/\D/g, '').length;
    return n >= 8 && n <= 15 ? { kind: 'TELEPHONE', why: 'telephone' } : null;
  }),
];

const emailRule: Rule = (text) => [
  ...scan(text, /(?<![\p{L}\p{N}._%+-])[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)*\.\p{L}{2,}/u, () => ({ kind: 'EMAIL', why: 'email' })),
  // Written so that robots miss it: « nom [at] domaine [point] fr ».
  ...scan(
    text,
    /(?<![\p{L}\p{N}._%+-])[\p{L}\p{N}._%+-]+[ \u00a0]?[[({](?:at|arobase)[\])}][ \u00a0]?[\p{L}\p{N}-]+(?:(?:\.|[ \u00a0]?[[({](?:dot|point)[\])}][ \u00a0]?)[\p{L}\p{N}-]+)+/iu,
    () => ({ kind: 'EMAIL', why: 'email' }),
  ),
];

/** « Mot de passe : … ». Only right after the words and a colon: a password inside a sentence is not looked for. */
const secretRule: Rule = (text) =>
  scan(text, /(?:mot de passe|\bmdp|password|code (?:secret|pin|d['’]acc[èe]s))[^\S\n]*[:=][^\S\n]*(?<v>\S{3,64})/i, () => ({ kind: 'SECRET', why: 'mot de passe' }));

const VOIE =
  '(?:rue|avenue|av\\.?|boulevard|bd\\.?|bld\\.?|place|pl\\.?|allées?|chemin|impasse|quai|cours|route|square|passage|villa|sentier|esplanade|résidence|lotissement|faubourg|hameau|promenade|ruelle|traverse|voie)';
const addressRule: Rule = (text) => [
  // Street line, with the town that follows it when there is one.
  ...scan(
    text,
    new RegExp(
      `(?<![\\w])\\d{1,4}(?:${S}?(?:bis|ter|quater|[A-Da-d]))?,?${S}+${VOIE}${S}+[^\\n,;.()]{2,60}?(?=[,;.()\\n]|${S}+\\d{5}\\b|$)(?:[,]?[ \\u00a0\\u202f]*\\n?[ \\u00a0\\u202f]*\\d{5}${S}+${WORD}(?:[ \\u00a0\\u202f-]${WORD})*(?:${S}+cedex(?:${S}+\\d{1,2})?)?(?:,${S}*France)?)?`,
      'i',
    ),
    () => ({ kind: 'ADRESSE', why: 'adresse' }),
  ),
  // Postal code and town alone.
  ...scan(
    text,
    new RegExp(`(?<![\\w€])(?:F-)?(?:0[1-9]|[1-8]\\d|9[0-8])\\d{3}${S}+(?!(?:EUR|Euros?|Kg|Km)\\b)[${UP}][${UP}${LOW}'’-]+(?:[ \\u00a0\\u202f-][${UP}][${UP}${LOW}'’-]+)*(?:${S}+(?:CEDEX|Cedex|cedex)(?:${S}+\\d{1,2})?)?(?:,${S}*France)?`),
    () => ({ kind: 'ADRESSE', why: 'code postal' }),
  ),
];

const birthRule: Rule = (text) => [
  ...scan(text, new RegExp(`(?:\\bn[ée]{1,2}(?:\\(e\\)|\\.e|·e)?${S}+(?:le|en)|naissance|\\bDDN|date[ _\\\\]*of[ _\\\\]*birth|\\bborn(?:${S}+on)?)[^\\d\\n]{0,20}(?<v>${DATE})`, 'i'), () => ({
    kind: 'NAISSANCE',
    why: 'date de naissance',
  })),
];

const taxRule: Rule = (text) =>
  scan(text, new RegExp(`(?<![\\w])[0-3]\\d${S}?\\d{2}${S}?\\d{3}${S}?\\d{3}${S}?\\d{3}(?![\\w])`), (_value, m) =>
    near(m, /fiscal|imp[oô]t|spi\b/i) ? { kind: 'FISCAL', why: 'numero fiscal' } : null,
  );

const plateRule: Rule = (text) => [
  ...scan(text, /(?<![\w-])[A-HJ-NP-TV-Z]{2}-\d{3}-[A-HJ-NP-TV-Z]{2}(?![\w-])/, (value) =>
    /^(?:SS|WW)|(?:SS)$/.test(value) ? null : { kind: 'PLAQUE', why: 'plaque' },
  ),
  ...scan(text, new RegExp(`(?<![\\w-])[A-HJ-NP-TV-Z]{2}${S}?\\d{3}${S}?[A-HJ-NP-TV-Z]{2}(?![\\w-])`), (_v, m) =>
    near(m, /immatricul|plaque|v[ée]hicule/i) ? { kind: 'PLAQUE', why: 'plaque' } : null,
  ),
];

/** « n° allocataire : 1234567 K ». The word gives the meaning, the value must hold a digit. */
const referenceRule: Rule = (text) =>
  scan(
    text,
    new RegExp(
      `(?:allocataire|adh[ée]rent|assur[ée]e?|client(?:e)?|b[ée]n[ée]ficiaire|dossier|contrat|police|passeport|permis|titre de s[ée]jour|carte d['’]identit[ée]|compte|matricule|sinistre|patiente?|usager|abonn[ée]e?|locataire|identifiant|identification|employ[ée]e?|salari[ée]e?|customer|employee|account|policy|routing|bban|r[ée]f[ée]rence)[ _]*(?:(?:n[°ºo]\\.?|num[ée]ro|number|no\\.?|id)[^\\S\\n]*)?(?:de[^\\S\\n]+\\w+[^\\S\\n]*)?[:#]?[^\\S\\n]*(?<v>(?=[A-Z0-9/-]*\\d[A-Z0-9/-]*\\d[A-Z0-9/-]*\\d)[A-Z0-9][A-Z0-9/-]{3,24}(?:${S}[A-Z](?![\\w]))?)(?![\\w])`,
      'i',
    ),
    (value) => (/^\d{4}$/.test(value) || new RegExp(`^${DATE}$`, 'i').test(value) ? null : { kind: 'IDENTIFIANT', why: 'référence' }),
  );

const NOT_NAMES = new Set(
  'monsieur madame mademoiselle messieurs mesdames le la les un une directeur directrice président présidente maire ministre préfet préfète juge docteur maître votre notre ce cette je vous nous objet cher chère agréer responsable gestionnaire conseiller conseillère'.split(' '),
);
/** United States social security number, common in translated forms. */
const ssnRule: Rule = (text) => scan(text, /(?<![\w-])\d{3}-\d{2}-\d{4}(?![\w-])/, () => ({ kind: 'IDENTIFIANT', why: 'ssn' }));

/** « Mme Claire Morel »: after a civility, capitalised words are a name. */
const civilityRule: Rule = (text) =>
  scan(
    text,
    new RegExp(`(?<![\\w])(?:M\\.|MM\\.|Mr\\.?|Mrs\\.?|Ms\\.?|Mme\\.?|Mlle\\.?|Monsieur|Madame|Mademoiselle|Maître|Me|Docteur|Dr\\.?)${S}+(?<v>${WORD}\\.?(?:${S}+(?:(?:de|du|des|la|le|van|von|el|ben|d['’])${S}*)*${WORD}){0,3})`),
    (value) => {
      const first = value.split(/[ \u00a0\u202f]/)[0]!.toLowerCase().replace(/^[ld]['’]/, '');
      return NOT_NAMES.has(first) ? null : { kind: 'PERSONNE', why: 'civilité' };
    },
  );

/** « votre fille Inès »: a first name alone gives the model little to go on, the family tie settles it. */
const kinRule: Rule = (text) =>
  scan(
    text,
    new RegExp(`(?:\\b(?:[Mm]a|[Mm]on|[Ss]a|[Ss]on|[Vv]otre|[Ll]eur|[Nn]otre)${S}+(?:fille|fils|enfant|b[ée]b[ée]|[ée]pou(?:se|x)|mari|femme|conjointe?|compagn(?:e|on)|concubine?|m[èe]re|p[èe]re|fr[èe]re|s(?:œ|oe)ur|neveu|ni[èe]ce|tante|oncle|cousine?),?)${S}+(?<v>${WORD}(?:${S}+${WORD}){0,2})`),
    (value) => (NOT_NAMES.has(value.split(/[ \u00a0\u202f]/)[0]!.toLowerCase()) ? null : { kind: 'PERSONNE', why: 'parenté' }),
  );

export const RULES: Record<string, { kind: Kind; run: Rule }> = {
  nir: { kind: 'NIR', run: nirRule },
  iban: { kind: 'IBAN', run: ibanRule },
  rib: { kind: 'IBAN', run: ribRule },
  carte: { kind: 'CARTE', run: cardRule },
  siret: { kind: 'SIRET', run: siretRule },
  telephone: { kind: 'TELEPHONE', run: phoneRule },
  email: { kind: 'EMAIL', run: emailRule },
  secret: { kind: 'SECRET', run: secretRule },
  adresse: { kind: 'ADRESSE', run: addressRule },
  naissance: { kind: 'NAISSANCE', run: birthRule },
  fiscal: { kind: 'FISCAL', run: taxRule },
  plaque: { kind: 'PLAQUE', run: plateRule },
  reference: { kind: 'IDENTIFIANT', run: referenceRule },
  civilite: { kind: 'PERSONNE', run: civilityRule },
  etranger: { kind: 'IDENTIFIANT', run: ssnRule },
  parente: { kind: 'PERSONNE', run: kinRule },
};

export function runRules(text: string): Span[] {
  return Object.values(RULES)
    .flatMap((r) => r.run(text))
    .map((f) => ({ ...f, source: 'rule' as const }))
    .sort((a, b) => a.start - b.start || b.end - a.end);
}
