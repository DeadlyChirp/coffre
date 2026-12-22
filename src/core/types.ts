/** Every kind of personal data Coffre knows how to mask. The value is the label prefix. */
export type Kind =
  | 'PERSONNE'
  | 'ADRESSE'
  | 'TELEPHONE'
  | 'EMAIL'
  | 'NIR'
  | 'IBAN'
  | 'CARTE'
  | 'SIRET'
  | 'NAISSANCE'
  | 'FISCAL'
  | 'PLAQUE'
  | 'IDENTIFIANT'
  | 'SECRET'
  /** A word the visitor masked. It says nothing about what the word is. */
  | 'MASQUÉ';

/** What the model or a rule found, before merging. Offsets are UTF-16, end excluded. */
export interface Span {
  start: number;
  end: number;
  kind: Kind;
  source: 'rule' | 'model' | 'repeat' | 'hand';
  /** Rule name, or the raw labels of the model. */
  why: string;
  /** Checksum verdict when the identifier has one. */
  check?: 'valid' | 'invalid';
  /** Model probability, 0 to 1. */
  score?: number;
}

/** A merged item with its stable label. */
export interface Item extends Span {
  text: string;
  label: string;
}
