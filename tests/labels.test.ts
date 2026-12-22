import { describe, expect, it } from 'vitest';
import { LETTER } from '../src/content/letter.ts';
import { label, LabelBook } from '../src/core/labels.ts';
import { merge, repeat } from '../src/core/merge.ts';
import { restore } from '../src/core/restore.ts';
import { runRules } from '../src/core/rules/index.ts';
import type { Kind, Span } from '../src/core/types.ts';

const model = (text: string, value: string, kind: Kind = 'PERSONNE', from = 0): Span => {
  const start = text.indexOf(value, from);
  if (start < 0) throw new Error(`not in text: ${value}`);
  return { start, end: start + value.length, kind, source: 'model', why: 'TEST', score: 0.9 };
};
const run = (text: string, extra: Span[] = []) => label(text, repeat(text, merge(text, [...runRules(text), ...extra])));

describe('merge', () => {
  it('a valid checksum beats the model on the same digits', () => {
    const t = 'compte FR76 3000 6000 0112 3456 7890 189 ouvert';
    const s = merge(t, [...runRules(t), model(t, '3000 6000 0112', 'TELEPHONE')]);
    expect(s.map((x) => [x.kind, x.check])).toEqual([['IBAN', 'valid']]);
  });
  it('keeps what sticks out of the stronger span', () => {
    const t = 'joindre Paul Durand paul@exemple.fr demain';
    const s = merge(t, [...runRules(t), model(t, 'Paul Durand paul@exemple.fr')]);
    expect(s.map((x) => t.slice(x.start, x.end))).toEqual(['Paul Durand', 'paul@exemple.fr']);
  });
  it('extends a model span cut in the middle of a word', () => {
    const t = 'voir Lacroix demain';
    expect(merge(t, [model(t, 'Lacr')]).map((x) => t.slice(x.start, x.end))).toEqual(['Lacroix']);
  });
  it('completes an address with its flat and a name with its initial', () => {
    const t = 'Margot S. Baron, 12 rue des Lilas, bâtiment C, appt 14B, puis Paris';
    const s = merge(t, [...runRules(t), model(t, 'Margot')]);
    expect(s.map((x) => t.slice(x.start, x.end))).toEqual(['Margot S. Baron', '12 rue des Lilas, bâtiment C, appt 14B']);
  });
  it('never returns overlapping spans', () => {
    const s = merge(LETTER, [...runRules(LETTER), model(LETTER, 'Claire Morel\n27 bis'), model(LETTER, 'Karim Benali, et', 'ADRESSE')]);
    for (let i = 1; i < s.length; i++) expect(s[i]!.start).toBeGreaterThanOrEqual(s[i - 1]!.end);
  });
  it('masks every other mention of a known name, but not the common word', () => {
    const t = 'M. Petit est venu. Petit a signé un petit chèque. PETIT.';
    expect(run(t).text).toBe('M. [PERSONNE_1] est venu. [PERSONNE_1] a signé un petit chèque. [PERSONNE_1].');
  });
});

describe('labels', () => {
  it('the same person keeps the same number', () => {
    const t = 'Mme Morel est venue. Claire Morel a signé. Claire reviendra.';
    const m = run(t, [model(t, 'Claire Morel')]);
    expect(m.text).toBe('Mme [PERSONNE_1_NOM] est venue. [PERSONNE_1] a signé. [PERSONNE_1_PRENOM] reviendra.');
    expect(m.table.get('PERSONNE_1')).toBe('Claire Morel');
  });
  it('an ambiguous surname gets its own number instead of a wrong one', () => {
    const t = 'Claire Morel et Karim Morel sont là. M. Morel signe.';
    const m = run(t, [model(t, 'Claire Morel'), model(t, 'Karim Morel')]);
    expect(m.text).toBe('[PERSONNE_1] et [PERSONNE_2] sont là. M. [PERSONNE_3] signe.');
  });
  it('reads the surname from the capitals', () => {
    const t = 'MOREL Claire. Mme Morel.';
    const m = run(t, [model(t, 'MOREL Claire')]);
    expect(m.table.get('PERSONNE_1_NOM')).toBe('MOREL');
  });
  it('the same number written differently gets one label', () => {
    const m = run('06 39 98 41 27 ou 06.39.98.41.27');
    expect(m.text).toBe('[TELEPHONE_1] ou [TELEPHONE_1]');
  });
  it('never reuses a label already typed in the document', () => {
    const m = run('[TELEPHONE_1] puis 06 39 98 41 27');
    expect(m.text).toBe('[TELEPHONE_1] puis [TELEPHONE_2]');
  });
});

describe('round trip', () => {
  const people = [model(LETTER, 'Claire Morel'), model(LETTER, 'Karim Benali'), model(LETTER, 'Inès'), model(LETTER, 'Sophie Lacroix')];
  const m = run(LETTER, people);

  it('mask then restore gives the letter back', () => {
    expect(restore(m.text, m.table).text).toBe(LETTER);
  });
  it('no masked value survives in the masked text', () => {
    for (const item of m.items) expect(m.text).not.toContain(item.text);
    expect(m.text).toContain('268\u00a0€');
  });
  it('labels moved, repeated and dressed up by the assistant', () => {
    const answer =
      'Bonjour **[PERSONNE_1]**, dites à [PERSONNE_2_PRENOM] d’appeler le [telephone 2] (oui, [TÉLÉPHONE_2]). ' +
      'Objet : \\[IDENTIFIANT\\_1\\]. Mme [Personne-1-Nom], votre compte IBAN_1 est à jour.';
    const r = restore(answer, m.table);
    expect(r.text).toBe(
      'Bonjour **Claire Morel**, dites à Karim d’appeler le 04 65 71 20 36 (oui, 04 65 71 20 36). ' +
        'Objet : VL-2026-48213. Mme Morel, votre compte FR76 3000 6000 0112 3456 7890 189 est à jour.',
    );
    expect(r.filled).toHaveLength(7);
    for (const f of r.filled) expect(r.text.slice(f.start, f.end)).toBe(m.table.get(f.label));
  });
  it('labels translated to English', () => {
    expect(restore('Dear [PERSON_1], call [PHONE_1] or [Persons_2].', m.table).text).toBe('Dear Claire Morel, call 06 39 98 41 27 or Karim Benali.');
  });
  it('reports a label that never existed and leaves ordinary words alone', () => {
    const r = restore('[PERSONNE_9] et une personne 1 fois sur 2 [1] [voir 2]', m.table);
    expect(r.text).toBe('[PERSONNE_9] et une personne 1 fois sur 2 [1] [voir 2]');
    expect(r.unknown).toContain('[PERSONNE_9]');
  });
});

describe('labels never change while the document is open', () => {
  const t = 'Office de Valmont. Mme Claire Morel et Karim Benali, 27 rue des Tanneurs, 69999 Valmont. Dossier VL-2026-48213, tél. 06 39 98 41 27. Olivier et sa boulangerie de Valmont.';
  const spans = merge(t, [...runRules(t), model(t, 'Claire Morel'), model(t, 'Karim Benali')]);
  const open = () => new LabelBook(t, spans);
  const labels = (b: LabelBook) => new Map(b.masked.items.filter((i) => i.source !== 'hand').map((i) => [i.start, i.label]));

  it('a late mask before every name renumbers nobody', () => {
    const b = open();
    const before = labels(b);
    expect(b.mask('Valmont')).toBe(2);
    expect(labels(b)).toEqual(before);
    expect(b.masked.text.startsWith('Office de [MASQUÉ_1]. Mme [PERSONNE_1] et [PERSONNE_2]')).toBe(true);
  });
  it('copy, mask late, paste the old answer back: the names are the right ones', () => {
    const b = open();
    const copied = b.masked.text;
    b.mask('Valmont');
    b.mask('Olivier');
    expect(restore(copied, b.masked.table).text).toBe(t);
    const answer = 'Bonjour [PERSONNE_1], [PERSONNE_2] a appelé le [TELEPHONE_1] pour le dossier [IDENTIFIANT_1].';
    expect(restore(answer, b.masked.table).text).toBe('Bonjour Claire Morel, Karim Benali a appelé le 06 39 98 41 27 pour le dossier VL-2026-48213.');
  });
  it('new words are numbered in the order they were masked, not in reading order', () => {
    const b = open();
    b.mask('Olivier');
    b.mask('Office');
    expect(b.masked.items.filter((i) => i.source === 'hand').map((i) => [i.text, i.label])).toEqual([['Office', 'MASQUÉ_2'], ['Olivier', 'MASQUÉ_1']]);
  });
  it('an undone word keeps its label, and an answer that holds it is still completed', () => {
    const b = open();
    b.mask('Olivier');
    const copied = b.masked.text;
    b.unmask('Olivier');
    expect(b.masked.text).toContain('Olivier');
    b.mask('Office');
    expect(b.masked.text).toContain('[MASQUÉ_2] de Valmont');
    expect(restore(copied, b.masked.table).text).toBe(t);
    b.mask('Olivier');
    expect(b.masked.text).toContain('[MASQUÉ_1] et sa boulangerie');
  });
  it('a phrase that runs into a bar masks only what is still visible', () => {
    const b = open();
    expect(b.mask('Office de Valmont. Mme Claire Morel')).toBe(1);
    expect(b.masked.text.startsWith('[MASQUÉ_1] [PERSONNE_1] et')).toBe(true);
    expect(restore(b.masked.text, b.masked.table).text).toBe(t);
  });
  it('says when a word is missing or already masked', () => {
    const b = open();
    expect(b.mask('Zorglub')).toBe('missing');
    expect(b.mask('Claire Morel')).toBe('already');
    expect(b.mask('Olivier')).toBe(1);
    expect(b.mask('Olivier')).toBe('already');
  });
  it('the neutral label comes back even without its accent or its brackets', () => {
    const b = open();
    b.mask('Olivier');
    expect(restore('[MASQUE_1], [Masqué 1], MASQUÉ_1', b.masked.table).text).toBe('Olivier, Olivier, Olivier');
  });
  it('never reuses a neutral label typed in the document', () => {
    const b = new LabelBook('[MASQUÉ_4] et Olivier', []);
    b.mask('Olivier');
    expect(b.masked.text).toBe('[MASQUÉ_4] et [MASQUÉ_5]');
  });
});
