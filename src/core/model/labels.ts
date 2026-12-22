/** Order of the model outputs, from the `id2label` table of Rampart (config.json). */
const ENTITIES = [
  'GIVEN_NAME',
  'SURNAME',
  'EMAIL',
  'PHONE',
  'URL',
  'TAX_ID',
  'BANK_ACCOUNT',
  'ROUTING_NUMBER',
  'GOVERNMENT_ID',
  'PASSPORT',
  'DRIVERS_LICENSE',
  'BUILDING_NUMBER',
  'STREET_NAME',
  'SECONDARY_ADDRESS',
  'CITY',
  'STATE',
  'ZIP_CODE',
];
export const LABELS: string[] = ['O', ...ENTITIES.flatMap((e) => [`B-${e}`, `I-${e}`])];
