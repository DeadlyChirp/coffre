/** Checksums of the identifiers found in French paperwork. Pure arithmetic, no network. */

const digits = (s: string) => s.replace(/\D/g, '');

/** Luhn: bank cards, SIREN, SIRET. */
export function luhn(value: string): boolean {
  const d = digits(value);
  if (!d) return false;
  let sum = 0;
  for (let i = 0; i < d.length; i++) {
    let n = Number(d[d.length - 1 - i]);
    if (i % 2 === 1) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
  }
  return sum % 10 === 0;
}

/** SIRET. La Poste (SIREN 356000000) is the documented exception: plain digit sum, multiple of 5. */
export function siret(value: string): boolean {
  const d = digits(value);
  if (d.length !== 14) return false;
  if (luhn(d)) return true;
  if (!d.startsWith('356000000')) return false;
  return [...d].reduce((sum, c) => sum + Number(c), 0) % 5 === 0;
}

/** Remainder of a long decimal string, one digit at a time. */
function mod(decimal: string, by: number): number {
  let r = 0;
  for (const c of decimal) r = (r * 10 + Number(c)) % by;
  return r;
}

/** Key of a 13 character social security number. Corsica (2A, 2B) counts as 19 and 18. */
export function nirKey(body: string): number | null {
  const s = body.replace(/\s/g, '').toUpperCase();
  if (!/^[12]\d{4}(\d{2}|2[AB])\d{6}$/.test(s)) return null;
  const decimal = s.replace('2A', '19').replace('2B', '18');
  return 97 - mod(decimal, 97);
}

export function nir(value: string): boolean {
  const s = value.replace(/[\s.]/g, '').toUpperCase();
  if (s.length !== 15) return false;
  const key = nirKey(s.slice(0, 13));
  return key !== null && key === Number(s.slice(13));
}

/** Key of a French RIB: bank (5), branch (5), account (11, letters allowed), key (2). */
export function rib(value: string): boolean {
  const s = value.replace(/\s/g, '').toUpperCase();
  if (!/^\d{10}[A-Z0-9]{11}\d{2}$/.test(s)) return false;
  // Letters count as 1 to 9, starting again at J (1) and S (2).
  const plain = [...s].map((c) => (/\d/.test(c) ? c : c < 'J' ? c.charCodeAt(0) - 64 : c < 'S' ? c.charCodeAt(0) - 73 : c.charCodeAt(0) - 81)).join('');
  const sum = 89 * mod(plain.slice(0, 5), 97) + 15 * mod(plain.slice(5, 10), 97) + 3 * mod(plain.slice(10, 21), 97);
  return 97 - (sum % 97) === Number(s.slice(21));
}

/** Lengths from the SWIFT IBAN registry, for the countries met in French paperwork. */
export const IBAN_LENGTH: Record<string, number> = {
  AD: 24, AT: 20, BE: 16, BG: 22, CH: 21, CY: 28, CZ: 24, DE: 22, DK: 18, EE: 20, ES: 24,
  FI: 18, FR: 27, GB: 22, GR: 27, HR: 21, HU: 28, IE: 22, IT: 27, LI: 21, LT: 20, LU: 20,
  LV: 21, MA: 28, MC: 27, MT: 31, NL: 18, NO: 15, PL: 28, PT: 25, RO: 24, SE: 24, SI: 19,
  SK: 24, SM: 27, TN: 24, TR: 26,
};

export function iban(value: string): boolean {
  const s = value.replace(/\s/g, '').toUpperCase();
  const length = IBAN_LENGTH[s.slice(0, 2)];
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(s)) return false;
  if (length !== undefined && s.length !== length) return false;
  const moved = s.slice(4) + s.slice(0, 4);
  const decimal = [...moved].map((c) => (/\d/.test(c) ? c : String(c.charCodeAt(0) - 55))).join('');
  return mod(decimal, 97) === 1;
}
