/**
 * Runs the "Other visas or residence" section (src/components/OtherDocuments.astro).
 * - issuer list = only countries/areas whose documents change something for the chosen passport
 *   (concessions it can use, and residence permits of our destinations)
 * - type list = only the document types that matter for the chosen issuer
 * - hidden completely when nothing applies to the passport
 * - documents are saved in this browser only (documents-store.ts)
 * - any button with data-open-docs opens the section and moves focus into it
 */
import { DOC_TYPE_LABELS, DOC_TYPES, MAX_DOCUMENTS, relevantIssuers, todayIsoLocal, type DocType, type TravelDocument } from '../lib/documents.ts';
import type { ClientData, ClientPassport } from '../data/planner-data.ts';
import { namesFrom } from '../data/planner-data.ts';
import { loadDocuments, saveDocuments } from './documents-store.ts';

export interface DocumentsUI {
  documents(): TravelDocument[];
  setPassport(passport: ClientPassport): void;
  open(): void;
}

export function initDocuments(opts: { data: ClientData; passport: ClientPassport; onChange: () => void }): DocumentsUI | null {
  const root = document.querySelector<HTMLElement>('[data-docs]');
  if (!root) return null;
  const toggle = root.querySelector<HTMLButtonElement>('[data-docs-toggle]')!;
  const body = root.querySelector<HTMLElement>('#docs-body')!;
  const list = root.querySelector<HTMLOListElement>('[data-doc-list]')!;
  const empty = root.querySelector<HTMLElement>('[data-docs-empty]')!;
  const addBtn = root.querySelector<HTMLButtonElement>('[data-doc-add]')!;
  const count = root.querySelector<HTMLElement>('[data-docs-count]')!;
  const announce = root.querySelector<HTMLElement>('[data-docs-announce]')!;
  const template = root.querySelector<HTMLTemplateElement>('#doc-row-template')!;

  const names = namesFrom(opts.data.passports);
  const destinations = Object.values(opts.data.destinations);
  const countryIds = opts.data.passports.filter((p) => p.kind === 'national').map((p) => p.id);
  let docs = loadDocuments();
  let relevant = new Map<string, Set<DocType>>();

  const save = () => {
    saveDocuments(docs);
    count.textContent = docs.length ? `(${docs.length})` : '';
    opts.onChange();
  };

  function setOpen(open: boolean) {
    toggle.setAttribute('aria-expanded', String(open));
    body.hidden = !open;
  }

  function option(value: string, label: string, selected: boolean) {
    const o = document.createElement('option');
    o.value = value;
    o.textContent = label;
    o.selected = selected;
    return o;
  }

  function fillTypes(select: HTMLSelectElement, doc: TravelDocument) {
    const allowed = new Set<DocType>(relevant.get(doc.issuer) ?? DOC_TYPES);
    allowed.add(doc.type); // keep the saved choice visible even if it has no effect now
    // Always in the same order: visa, temporary residence, permanent residence, APEC card.
    const types = DOC_TYPES.filter((t) => allowed.has(t));
    select.replaceChildren(...types.map((t) => option(t, DOC_TYPE_LABELS[t], t === doc.type)));
  }

  function render(focusId?: string, focusField = 'issuer') {
    list.replaceChildren();
    const issuers = [...relevant.keys()].sort((a, b) => (names.get(a) ?? a).localeCompare(names.get(b) ?? b));
    docs.forEach((doc, i) => {
      const li = template.content.firstElementChild!.cloneNode(true) as HTMLLIElement;
      const n = i + 1;
      li.querySelector('[data-doc-legend]')!.textContent = `Document ${n}`;
      for (const f of ['issuer', 'type', 'validUntil'] as const) {
        const el = li.querySelector<HTMLInputElement | HTMLSelectElement>(`[data-doc-field="${f}"]`)!;
        el.id = `${doc.id}-${f}`;
        li.querySelector<HTMLLabelElement>(`[data-for="${f}"]`)!.htmlFor = el.id;
      }
      const issuer = li.querySelector<HTMLSelectElement>('[data-doc-field="issuer"]')!;
      const opts2 = [option('', 'Choose a country or area', !doc.issuer)];
      for (const id of issuers) opts2.push(option(id, names.get(id) ?? id, id === doc.issuer));
      if (doc.issuer && !relevant.has(doc.issuer)) opts2.push(option(doc.issuer, `${names.get(doc.issuer) ?? doc.issuer} (no effect for this passport)`, true));
      issuer.replaceChildren(...opts2);

      const type = li.querySelector<HTMLSelectElement>('[data-doc-field="type"]')!;
      fillTypes(type, doc);
      const until = li.querySelector<HTMLInputElement>('[data-doc-field="validUntil"]')!;
      until.value = doc.validUntil;

      issuer.addEventListener('change', () => {
        doc.issuer = issuer.value;
        const allowed = relevant.get(doc.issuer);
        if (allowed && !allowed.has(doc.type)) doc.type = [...allowed][0]!;
        fillTypes(type, doc);
        save();
      });
      type.addEventListener('change', () => {
        doc.type = type.value as DocType;
        save();
      });
      until.addEventListener('input', () => {
        doc.validUntil = until.value;
        save();
      });
      const remove = li.querySelector<HTMLButtonElement>('[data-doc-remove]')!;
      remove.setAttribute('aria-label', `Remove document ${n}`);
      remove.addEventListener('click', () => {
        docs.splice(i, 1);
        render(docs[i]?.id ?? docs[i - 1]?.id);
        if (!docs.length) addBtn.focus();
        announce.textContent = `Document ${n} removed.`;
        save();
      });
      list.append(li);
    });
    empty.hidden = docs.length > 0;
    addBtn.disabled = docs.length >= MAX_DOCUMENTS;
    addBtn.textContent = docs.length >= MAX_DOCUMENTS ? `Maximum ${MAX_DOCUMENTS} documents` : '+ Add a document';
    count.textContent = docs.length ? `(${docs.length})` : '';
    if (focusId) document.getElementById(`${focusId}-${focusField}`)?.focus();
  }

  addBtn.addEventListener('click', () => {
    if (docs.length >= MAX_DOCUMENTS) return;
    const doc: TravelDocument = { id: `d${Math.random().toString(36).slice(2, 8)}`, issuer: '', type: 'visa', validUntil: '' };
    docs.push(doc);
    render(doc.id);
    announce.textContent = `Document ${docs.length} added.`;
    save();
  });
  toggle.addEventListener('click', () => setOpen(toggle.getAttribute('aria-expanded') !== 'true'));

  const ui: DocumentsUI = {
    documents: () => docs.filter((d) => d.issuer && d.validUntil),
    setPassport(passport) {
      relevant = relevantIssuers(passport, destinations, todayIsoLocal(), countryIds);
      root.hidden = relevant.size === 0;
      render();
    },
    open() {
      if (root.hidden) return;
      setOpen(true);
      root.scrollIntoView({ behavior: 'smooth', block: 'start' });
      if (!docs.length) addBtn.click();
      else (list.querySelector<HTMLElement>('select') ?? addBtn).focus({ preventScroll: true });
    },
  };

  // Any "Add it?" button on the page opens the section.
  document.addEventListener('click', (e) => {
    if ((e.target as HTMLElement).closest('[data-open-docs]')) ui.open();
  });

  ui.setPassport(opts.passport);
  if (docs.length) setOpen(true);
  return ui;
}
