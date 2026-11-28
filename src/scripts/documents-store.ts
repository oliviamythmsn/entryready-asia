/**
 * The traveller's "Other visas and residence" documents, saved ONLY in this browser
 * (localStorage key "entryready:documents"). Never sent anywhere.
 * Also remembers "No" answers to "Do you have one of these?" per destination
 * (key "entryready:docs-answers").
 */
import { DOC_TYPES, MAX_DOCUMENTS, type DocType, type TravelDocument } from '../lib/documents.ts';

const KEY = 'entryready:documents';
const ANSWERS = 'entryready:docs-answers';

/** Older saved types → current ones ("temporary_residence" became "residence"). */
const OLD_TYPES: Record<string, DocType> = { temporary_residence: 'residence' };

export const newDocumentId = () => `d${Math.random().toString(36).slice(2, 8)}`;

export function loadDocuments(): TravelDocument[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    if (!Array.isArray(raw)) return [];
    return raw
      .filter((d) => d && typeof d === 'object' && typeof d.issuer === 'string' && d.issuer)
      .map((d) => ({
        id: typeof d.id === 'string' ? d.id : newDocumentId(),
        issuer: String(d.issuer),
        type: (DOC_TYPES as string[]).includes(d.type) ? (d.type as DocType) : OLD_TYPES[d.type],
        validUntil: typeof d.validUntil === 'string' ? d.validUntil : '',
      }))
      .filter((d): d is TravelDocument => Boolean(d.type)) // e.g. old APEC cards are dropped
      .slice(0, MAX_DOCUMENTS);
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

function loadAnswers(): Record<string, 'no'> {
  try {
    const raw = JSON.parse(localStorage.getItem(ANSWERS) ?? '{}');
    return raw && typeof raw === 'object' ? raw : {};
  } catch {
    return {};
  }
}

/** Has the traveller answered "No" for this destination? */
export const answeredNo = (destId: string) => loadAnswers()[destId] === 'no';

export function setAnswer(destId: string, no: boolean) {
  const all = loadAnswers();
  if (no) all[destId] = 'no';
  else delete all[destId];
  try {
    localStorage.setItem(ANSWERS, JSON.stringify(all));
  } catch {
    /* not remembered */
  }
}
