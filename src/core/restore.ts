/** Puts the real values back into a text written by someone who only saw the labels. */

/** Other ways an assistant may write our prefixes: accents, plural, English. */
const ALIAS: Record<string, string> = {
  PERSON: 'PERSONNE', PEOPLE: 'PERSONNE', NAME: 'PERSONNE', ADDRESS: 'ADRESSE', PHONE: 'TELEPHONE', TELEPHONES: 'TELEPHONE',
  MAIL: 'EMAIL', COURRIEL: 'EMAIL', CARD: 'CARTE', BIRTH: 'NAISSANCE', BIRTHDATE: 'NAISSANCE', TAX: 'FISCAL', PLATE: 'PLAQUE',
  IDENTIFIER: 'IDENTIFIANT', ID: 'IDENTIFIANT', PASSWORD: 'SECRET', MASQUE: 'MASQUÉ', MASKED: 'MASQUÉ',
};
const FORM: Record<string, string> = { NOM: 'NOM', SURNAME: 'NOM', LASTNAME: 'NOM', PRENOM: 'PRENOM', FIRSTNAME: 'PRENOM' };

const upper = (s: string) => s.normalize('NFKD').replace(/\p{M}/gu, '').toUpperCase();

export interface Restored {
  text: string;
  /** Where the real values went, for the interface. */
  filled: { start: number; end: number; label: string }[];
  /** Labels the assistant wrote that we never gave out. */
  unknown: string[];
}

// In brackets we accept spaces, hyphens, escaped underscores and any case. Without brackets, only the exact form.
const LABEL =
  /\\?\[[ \u00a0]*([\p{L}]{2,14})(?:[ \u00a0_-]|\\_)+(\d{1,3})(?:(?:[ \u00a0_-]|\\_)+(\p{L}{3,9}))?[ \u00a0]*\\?\]|(?<![\p{L}\p{N}_])([A-ZÉ]{3,12})\\?_(\d{1,3})(?:\\?_(NOM|PRENOM))?(?![\p{L}\p{N}_])/gu;

export function restore(answer: string, table: ReadonlyMap<string, string>): Restored {
  let text = '';
  let at = 0;
  const filled: Restored['filled'] = [];
  const unknown: string[] = [];
  for (const m of answer.matchAll(LABEL)) {
    const prefix = upper(m[1] ?? m[4]!);
    const singular = prefix.replace(/S$/, '');
    const kind = ALIAS[prefix] ?? ALIAS[singular] ?? (table.has(`${prefix}_1`) ? prefix : singular);
    const formText = m[3] ?? m[6];
    const form = formText ? FORM[upper(formText)] : undefined;
    const base = `${kind}_${Number(m[2] ?? m[5])}`;
    const value = (form && table.get(`${base}_${form}`)) ?? table.get(base);
    if (value === undefined) {
      if (m[1]) unknown.push(m[0]);
      continue;
    }
    text += answer.slice(at, m.index);
    filled.push({ start: text.length, end: text.length + value.length, label: form ? `${base}_${form}` : base });
    text += value;
    at = m.index + m[0].length;
  }
  return { text: text + answer.slice(at), filled, unknown };
}
