import { describe, expect, it } from 'vitest';
import { iban, luhn, nir, nirKey, rib, siret } from '../src/core/rules/checksums.ts';
import { runRules } from '../src/core/rules/index.ts';
import type { Kind } from '../src/core/types.ts';

const found = (text: string, kind: Kind) =>
  [...new Set(runRules(text).filter((s) => s.kind === kind).map((s) => text.slice(s.start, s.end)))];

describe('checksums', () => {
  it('computes the key of a social security number, Corsica included', () => {
    expect(nirKey('2840569999001')).toBe(17);
    expect(nir('2 84 05 69 999 001 17')).toBe(true);
    expect(nir('1 84 07 2A 004 123 40')).toBe(true);
    expect(nir('2 91 11 2B 033 456 87')).toBe(true);
  });
  it('refuses a wrong key, a swapped digit and a wrong length', () => {
    expect(nir('2 84 05 69 999 001 18')).toBe(false);
    expect(nir('2 84 50 69 999 001 17')).toBe(false);
    expect(nir('2 84 05 69 999 001')).toBe(false);
    expect(nirKey('3840569999001')).toBeNull();
  });
  it('checks an IBAN by its remainder and its national length', () => {
    expect(iban('FR76 3000 6000 0112 3456 7890 189')).toBe(true);
    expect(iban('DE89 3704 0044 0532 0130 00')).toBe(true);
    expect(iban('FR76 3000 6000 0112 3456 7890 188')).toBe(false);
    expect(iban('FR76 3000 6000 0112 3456 7890')).toBe(false);
  });
  it('checks the key of a RIB, letters included', () => {
    expect(rib('30006 00001 12345678901 89')).toBe(true);
    expect(rib('20041 01005 0500013M026 06')).toBe(true);
    expect(rib('30006 00001 12345678901 88')).toBe(false);
  });
  it('checks cards and company numbers with Luhn, La Poste apart', () => {
    expect(luhn('4970 1012 3456 7893')).toBe(true);
    expect(luhn('4970 1012 3456 7890')).toBe(false);
    expect(siret('999 001 001 00018')).toBe(true);
    expect(siret('999 001 001 00019')).toBe(false);
    expect(siret('356 000 000 09075')).toBe(true);
  });
});

describe('rules on text', () => {
  it('NIR: valid anywhere, wrong key only next to the right words, never a plain number', () => {
    expect(found('Dossier de 2 84 05 69 999 001 17.', 'NIR')).toEqual(['2 84 05 69 999 001 17']);
    expect(found('sécurité sociale : 284056999900118', 'NIR')).toEqual(['284056999900118']);
    expect(found('Commande 284056999900118 expédiée', 'NIR')).toEqual([]);
  });
  it('IBAN: stops at the national length and survives no-break spaces', () => {
    expect(found('FR76 3000 6000 0112 3456 7890 189 BIC AGRIFRPP', 'IBAN')).toEqual(['FR76 3000 6000 0112 3456 7890 189']);
    expect(found('FR76\u00a03000\u202f6000 0112 3456 7890 189', 'IBAN')).toHaveLength(1);
    expect(found('référence AB12 suivie de texte', 'IBAN')).toEqual([]);
  });
  it('card: needs Luhn or the word', () => {
    expect(found('payé avec 4970 1012 3456 7893', 'CARTE')).toEqual(['4970 1012 3456 7893']);
    expect(found('numéro 4970101234567890', 'CARTE')).toEqual([]);
    expect(found('numéro 4970 1012 3456 7890', 'CARTE')).toEqual(['4970 1012 3456 7890']);
    expect(found('carte bancaire 4970 1012 3456 7890', 'CARTE')).toEqual(['4970 1012 3456 7890']);
  });
  it('SIRET with its key, SIREN with its word', () => {
    expect(found('Établissement 999 001 001 00018', 'SIRET')).toEqual(['999 001 001 00018']);
    expect(found('RCS Lyon 999 001 001', 'SIRET')).toEqual(['999 001 001']);
    expect(found('un total de 999 001 001 euros', 'SIRET')).toEqual([]);
  });
  it('phone: national, international, dotted; not a longer number', () => {
    for (const n of ['06 39 98 41 27', '06.39.98.41.27', '0639984127', '+33 6 39 98 41 27', '+33 (0)6 39 98 41 27', '0033 6 39 98 41 27']) {
      expect(found(`Appelez le ${n}, merci`, 'TELEPHONE')).toEqual([n]);
    }
    expect(found('Tél. : (04378) 544183', 'TELEPHONE')).toEqual(['(04378) 544183']);
    expect(found('lot 063998412799', 'TELEPHONE')).toEqual([]);
    expect(found('Total : 212 € et 268 €', 'TELEPHONE')).toEqual([]);
  });
  it('e-mail without the final dot', () => {
    expect(found('Écrivez à claire.morel@exemple.fr.', 'EMAIL')).toEqual(['claire.morel@exemple.fr']);
    expect(found('le compte @valmont', 'EMAIL')).toEqual([]);
  });
  it('address over two lines, and a town alone', () => {
    expect(found('27 bis rue des Tanneurs\n69999 Valmont\n\nMadame', 'ADRESSE')).toContain('27 bis rue des Tanneurs\n69999 Valmont');
    expect(found('Il habite 33000 Bordeaux depuis', 'ADRESSE')).toEqual(['33000 Bordeaux']);
    expect(found('un prêt de 15000 Euros', 'ADRESSE')).toEqual([]);
  });
  it('birth date only when the text says it is one', () => {
    expect(found('Inès, née le 3 mai 2019', 'NAISSANCE')).toEqual(['3 mai 2019']);
    expect(found('Date de naissance : 03/05/2019', 'NAISSANCE')).toEqual(['03/05/2019']);
    expect(found('Valmont, le 9 décembre 2026', 'NAISSANCE')).toEqual([]);
  });
  it('tax number and plate', () => {
    expect(found('Numéro fiscal : 30 23 217 600 053', 'FISCAL')).toEqual(['30 23 217 600 053']);
    expect(found('Total 30 23 217 600 053', 'FISCAL')).toEqual([]);
    expect(found('le véhicule AB-123-CD', 'PLAQUE')).toEqual(['AB-123-CD']);
    expect(found('la norme AI-123-CD', 'PLAQUE')).toEqual([]);
  });
  it('file numbers next to their word', () => {
    expect(found('dossier n° VL-2026-48213', 'IDENTIFIANT')).toEqual(['VL-2026-48213']);
    expect(found('N° allocataire : 1234567 K', 'IDENTIFIANT')).toEqual(['1234567 K']);
    expect(found('le contrat de 2026', 'IDENTIFIANT')).toEqual([]);
  });
  it('first names after a family tie', () => {
    expect(found('et votre fille Inès, née en mai', 'PERSONNE')).toEqual(['Inès']);
    expect(found('votre mère habite Lyon', 'PERSONNE')).toEqual([]);
    expect(found('La fille du train', 'PERSONNE')).toEqual([]);
  });
  it('names after a civility, but not a function', () => {
    expect(found('Mme Claire Morel habite', 'PERSONNE')).toEqual(['Claire Morel']);
    expect(found('Madame la Directrice', 'PERSONNE')).toEqual([]);
    expect(found('Madame, Monsieur, nous', 'PERSONNE')).toEqual([]);
    expect(found("M. Jean-Marc d'Aubigny viendra", 'PERSONNE')).toEqual(["Jean-Marc d'Aubigny"]);
  });
  it('password after its name, and an e-mail written for humans', () => {
    expect(found('Mot de passe : Tilleul-1987!', 'SECRET')).toEqual(['Tilleul-1987!']);
    expect(found('mdp: abc123 puis', 'SECRET')).toEqual(['abc123']);
    expect(found('Le mot de passe a été changé hier.', 'SECRET')).toEqual([]);
    expect(found('Écrivez à paul.durand [at] exemple.fr ou jeanne(arobase)exemple[point]fr.', 'EMAIL')).toEqual(['paul.durand [at] exemple.fr', 'jeanne(arobase)exemple[point]fr']);
    expect(found('Rendez-vous [at] 15 h', 'EMAIL')).toEqual([]);
  });
});
