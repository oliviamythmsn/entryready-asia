/**
 * The traveller's "Other visas or residence" documents, saved ONLY in this browser
 * (localStorage key "entryready:documents"). Never sent anywhere.
 */
import { DOC_TYPES, MAX_DOCUMENTS, type TravelDocument } from '../lib/documents.ts';

const KEY = 'entryready:documents';

export function loadDocuments(): TravelDocument[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    if (!Array.isArray(raw)) return [];
    return raw
      .filter((d) => d && typeof d === 'object')
      .slice(0, MAX_DOCUMENTS)
      .map((d) => ({
        id: typeof d.id === 'string' ? d.id : `d${Math.random().toString(36).slice(2, 8)}`,
        issuer: typeof d.issuer === 'string' ? d.issuer : '',
        type: (DOC_TYPES as string[]).includes(d.type) ? d.type : 'visa',
        validUntil: typeof d.validUntil === 'string' ? d.validUntil : '',
      }));
  } catch {
    return [];
  }
}

export function saveDocuments(docs: TravelDocument[]) {
  try {
    if (docs.length) localStorage.setItem(KEY, JSON.stringify(docs));
    else localStorage.removeItem(KEY);
  } catch {
    /* storage unavailable: documents just aren't remembered */
  }
}
