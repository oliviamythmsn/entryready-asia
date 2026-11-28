/**
 * "I also hold …" options. Concessions in the destination files refer to these ids
 * in "requiresAny". To add an option, add it here (the build checks the ids).
 */
export const EXTRA_DOCS = [
  { id: 'us-visa', label: 'A valid US visa' },
  { id: 'uk-visa', label: 'A valid UK visa' },
  { id: 'schengen-visa', label: 'A valid Schengen visa' },
  { id: 'japan-visa', label: 'A valid Japan visa' },
  { id: 'canada-visa', label: 'A valid Canada visa' },
  { id: 'australia-visa', label: 'A valid Australia visa' },
  { id: 'nz-visa', label: 'A valid New Zealand visa' },
  { id: 'korea-visa', label: 'A valid South Korea visa' },
  { id: 'singapore-visa', label: 'A valid Singapore visa' },
  { id: 'residence-permit', label: 'A residence permit (another country)' },
] as const;

export type ExtraDocId = (typeof EXTRA_DOCS)[number]['id'];
export const EXTRA_DOC_IDS: Set<string> = new Set(EXTRA_DOCS.map((d) => d.id));
