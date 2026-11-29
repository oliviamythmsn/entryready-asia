/**
 * Passport list helpers: which entries are "Other travel documents" (not a country's passport),
 * and the one-line explanations shown in the passport picker.
 */
export const OTHER_DOCUMENT_IDS = ['refugee-td', 'stateless-td', 'un-lp', 'gb-bno'];

export const PASSPORT_NOTES: Record<string, string> = {
  'refugee-td': 'Issued to recognised refugees by the country they live in (1951 Convention travel document).',
  'stateless-td': 'Issued to stateless people by the country they live in (1954 Convention travel document).',
  'un-lp': 'Issued by the United Nations to its staff for official travel.',
  'gb-bno': 'A UK passport held by some Hong Kong residents. Not the same as a British Citizen passport.',
  hk: 'For HKSAR passports. Residents with another passport should choose that country.',
  mo: 'For Macao SAR passports. Residents with another passport should choose that country.',
};
