/**
 * "OTHER VISAS AND RESIDENCE" in the browser:
 * - the line under the passport picker (DocsLauncher.astro): "Holding a visa or residence card
 *   from … could change N of your 10 results. Check now →" and "Your other visas and residence (2)"
 * - the guided steps dialog (DocsDialog.astro): issuer → type → expiry → what changed
 * - buttons inside Visa cards: "Yes, add it" / "No" / "Change answer" / "What if I didn't have it?"
 * Documents and answers are saved ONLY on this device (documents-store.ts).
 * The page passes onChange to redraw its results whenever something changes.
 */
import {
  DOC_TYPE_LABELS,
  MAX_DOCUMENTS,
  describeDocument,
  documentChanges,
  issuerName,
  issuerPhrase,
  orList,
  relevantIssuers,
  specialRuleIssuers,
  todayIsoLocal,
  type DocType,
  type TravelDocument,
} from '../lib/documents.ts';
import { formatDay, parseDay } from '../lib/dates.ts';
import { namesFrom, schengenFrom, type ClientData, type ClientPassport } from '../data/planner-data.ts';
import { loadDocuments, newDocumentId, saveDocuments, setAnswer } from './documents-store.ts';

export interface DocsController {
  documents(): TravelDocument[];
  setPassport(p: ClientPassport): void;
  openAdd(): void;
  openList(): void;
}

type Screen = 'list' | 'issuer' | 'other' | 'type' | 'expiry' | 'result';
const TITLES: Record<Screen, string> = {
  list: 'Your other visas and residence',
  issuer: 'Issued by which country?',
  other: 'No special rules found',
  type: 'What type is it?',
  expiry: 'When does it expire?',
  result: 'What changes',
};
const STEP: Partial<Record<Screen, string>> = { issuer: 'Step 1 of 3', type: 'Step 2 of 3', expiry: 'Step 3 of 3' };
/** Short text badges for issuer tiles (no flags, no emoji). */
const BADGE: Record<string, string> = { us: 'US', gb: 'UK', schengen: 'EU' };

let booted: DocsController | null = null;

export function initDocsController(opts: { data: ClientData; passport: ClientPassport; onChange: () => void }): DocsController {
  if (booted) {
    booted.setPassport(opts.passport);
    return booted;
  }
  const { data } = opts;
  const names = namesFrom(data.passports);
  const schengen = schengenFrom(data.passports);
  const dests = Object.values(data.destinations);
  const ctx = () => ({ today: todayIsoLocal(), names, schengen });
  let passport = opts.passport;
  let docs = loadDocuments();

  const changed = () => {
    saveDocuments(docs);
    refreshLauncher();
    opts.onChange();
  };

  /* ---------- Line under the passport picker ---------- */
  function refreshLauncher() {
    const { issuers, destinations } = specialRuleIssuers(passport, dests, todayIsoLocal());
    for (const launcher of document.querySelectorAll<HTMLElement>('[data-docs-launcher]')) {
      const benefit = launcher.querySelector<HTMLElement>('[data-docs-benefit]')!;
      const n = destinations.length;
      // Never shown when nothing could change.
      benefit.hidden = n === 0 || docs.length > 0;
      launcher.querySelector('[data-docs-benefit-text]')!.textContent = n
        ? `Holding a visa or residence card from ${orList(issuers.slice(0, 3).map((i) => issuerPhrase(i, names)))} could change ${n} of your ${dests.length} results.`
        : '';
      const saved = launcher.querySelector<HTMLElement>('[data-docs-saved]')!;
      saved.hidden = docs.length === 0;
      launcher.querySelector('[data-docs-count]')!.textContent = String(docs.length);
    }
  }

  /* ---------- The dialog ---------- */
  const dlg = document.querySelector<HTMLDialogElement>('[data-docs-dialog]');
  let opener: HTMLElement | null = null;
  const draft: { id: string | null; issuer: string; type: DocType; validUntil: string } = { id: null, issuer: '', type: 'visa', validUntil: '' };
  let history: Screen[] = [];

  const $ = <T extends Element>(sel: string) => dlg!.querySelector<T>(sel)!;
  const announce = (text: string) => {
    if (dlg) $('[data-dlg-announce]').textContent = text;
  };

  function show(screen: Screen, { push = true } = {}) {
    if (!dlg) return;
    if (push) history.push(screen);
    for (const el of dlg.querySelectorAll<HTMLElement>('[data-screen]')) el.hidden = el.dataset.screen !== screen;
    const title = $<HTMLElement>('[data-dlg-title]');
    title.textContent = TITLES[screen];
    $<HTMLElement>('[data-dlg-step]').textContent = STEP[screen] ?? '';
    $<HTMLElement>('[data-dlg-back]').hidden = history.length < 2;
    if (screen === 'list') renderList();
    if (screen === 'issuer') renderIssuers();
    // Show the current choice only when editing a saved document.
    if (screen === 'type') markChoice('[data-type]', draft.id ? draft.type : '', 'type');
    if (screen === 'expiry') {
      const input = $<HTMLInputElement>('[data-expiry]');
      input.value = draft.validUntil;
      $<HTMLElement>('[data-expiry-error]').hidden = true;
    }
    // Move focus to the new question so screen readers read it.
    title.focus();
  }

  function open(first: Screen) {
    if (!dlg) return;
    opener = document.activeElement as HTMLElement | null;
    history = [];
    if (!dlg.open) dlg.showModal();
    show(first);
  }

  function close() {
    if (dlg?.open) dlg.close();
  }

  /** Start the guided steps for a new document (or the list when the maximum is reached). */
  function openAdd() {
    Object.assign(draft, { id: null, issuer: '', type: 'visa' as DocType, validUntil: '' });
    open(docs.length >= MAX_DOCUMENTS ? 'list' : 'issuer');
  }

  function startAdd() {
    if (docs.length >= MAX_DOCUMENTS) {
      show('list');
      announce(`You can add up to ${MAX_DOCUMENTS} documents.`);
      return;
    }
    Object.assign(draft, { id: null, issuer: '', type: 'visa' as DocType, validUntil: '' });
    show('issuer');
  }

  function renderList() {
    const list = $<HTMLUListElement>('[data-list]');
    list.replaceChildren();
    for (const d of docs) {
      const li = document.createElement('li');
      li.className = 'docs-saved-item';
      const text = document.createElement('div');
      const name = document.createElement('p');
      name.className = 'docs-saved-name';
      name.textContent = describeDocument(d, names);
      const until = document.createElement('p');
      until.className = 'muted';
      until.textContent = `Valid until ${formatDay(parseDay(d.validUntil)!)}`;
      text.append(name, until);
      const edit = button('Edit', 'btn btn--outline btn--small', `Edit ${name.textContent}`, () => {
        Object.assign(draft, { id: d.id, issuer: d.issuer, type: d.type, validUntil: d.validUntil });
        show('issuer');
      });
      const remove = button('Remove', 'btn btn--outline btn--small docs-remove', `Remove ${name.textContent}`, () => {
        docs = docs.filter((x) => x.id !== d.id);
        changed();
        show('list', { push: false });
        announce(`${name.textContent} removed.`);
      });
      const actions = document.createElement('div');
      actions.className = 'docs-saved-actions';
      actions.append(edit, remove);
      li.append(text, actions);
      list.append(li);
    }
    $<HTMLElement>('[data-list-empty]').hidden = docs.length > 0;
    const add = $<HTMLButtonElement>('[data-dlg-add]');
    add.disabled = docs.length >= MAX_DOCUMENTS;
    add.textContent = docs.length >= MAX_DOCUMENTS ? `Maximum ${MAX_DOCUMENTS} documents` : docs.length ? 'Add another document' : 'Add a document';
  }

  function button(text: string, className: string, label: string, onClick: () => void) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = className;
    b.textContent = text;
    b.setAttribute('aria-label', label);
    b.addEventListener('click', onClick);
    return b;
  }

  function renderIssuers() {
    const box = $<HTMLElement>('[data-issuer-groups]');
    box.replaceChildren();
    const today = todayIsoLocal();
    const special = specialRuleIssuers(passport, dests, today).issuers;
    const all = relevantIssuers(passport, dests, today);
    const resident = [...all.keys()].filter((i) => !special.includes(i)).sort((a, b) => issuerName(a, names).localeCompare(issuerName(b, names)));
    const group = (title: string, ids: string[]) => {
      if (!ids.length) return;
      const h = document.createElement('h3');
      h.className = 'choice-group-title';
      h.textContent = title;
      const grid = document.createElement('div');
      grid.className = 'choice-grid';
      for (const id of ids) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'choice';
        b.dataset.issuer = id;
        const badge = document.createElement('span');
        badge.className = 'choice-badge';
        badge.setAttribute('aria-hidden', 'true');
        badge.textContent = BADGE[id] ?? id.toUpperCase();
        const t = document.createElement('span');
        t.className = 'choice-text';
        t.textContent = issuerName(id, names);
        b.append(badge, t);
        grid.append(b);
      }
      box.append(h, grid);
    };
    group('Can change results for your passport', special);
    group('Residence in a country you might visit', resident);
    markChoice('[data-issuer]', draft.id ? draft.issuer : '', 'issuer');
  }

  /** Show the current choice (when editing) on the tiles. */
  function markChoice(sel: string, value: string, key: 'issuer' | 'type') {
    for (const b of dlg!.querySelectorAll<HTMLElement>(sel)) {
      const on = (key === 'issuer' ? b.dataset.issuer : b.dataset.type) === value;
      b.classList.toggle('is-current', on);
      if (on) b.setAttribute('aria-current', 'true');
      else b.removeAttribute('aria-current');
    }
  }

  function save() {
    const input = $<HTMLInputElement>('[data-expiry]');
    if (!parseDay(input.value)) {
      $<HTMLElement>('[data-expiry-error]').hidden = false;
      input.setAttribute('aria-invalid', 'true');
      input.focus();
      return;
    }
    input.removeAttribute('aria-invalid');
    draft.validUntil = input.value;
    const doc: TravelDocument = { id: draft.id ?? newDocumentId(), issuer: draft.issuer, type: draft.type, validUntil: draft.validUntil };
    const others = docs.filter((d) => d.id !== doc.id);
    docs = draft.id ? docs.map((d) => (d.id === doc.id ? doc : d)) : [...docs, doc];
    changed();

    // What this document changes, before → after.
    const changes = documentChanges(passport, dests, others, doc, ctx());
    const label = describeDocument(doc, names);
    const list = $<HTMLUListElement>('[data-changes]');
    list.replaceChildren(
      ...changes.map((c) => {
        const li = document.createElement('li');
        const strong = document.createElement('strong');
        strong.textContent = `${c.destination}: `;
        const before = document.createElement('span');
        before.className = 'docs-before';
        before.textContent = c.before;
        const after = document.createElement('span');
        after.className = 'docs-after';
        after.textContent = c.after;
        const arrow = document.createElement('span');
        arrow.textContent = ' → ';
        arrow.setAttribute('aria-label', 'becomes');
        li.append(strong, before, arrow, after);
        return li;
      }),
    );
    $<HTMLElement>('[data-no-change]').hidden = changes.length > 0;
    list.hidden = changes.length === 0;
    TITLES.result = changes.length ? `Your ${label} changes ${changes.length} result${changes.length === 1 ? '' : 's'}` : `Your ${label} is saved`;
    $<HTMLButtonElement>('[data-dlg-another]').hidden = docs.length >= MAX_DOCUMENTS;
    history = ['list'];
    show('result');
  }

  if (dlg) {
    dlg.addEventListener('click', (e) => {
      const t = e.target as HTMLElement;
      if (t === dlg) return close(); // click on the backdrop
      const issuer = t.closest<HTMLElement>('[data-issuer]')?.dataset.issuer;
      if (issuer) {
        if (issuer === 'other') return show('other');
        draft.issuer = issuer;
        return show('type');
      }
      const type = t.closest<HTMLElement>('[data-type]')?.dataset.type as DocType | undefined;
      if (type) {
        draft.type = type;
        return show('expiry');
      }
      if (t.closest('[data-dlg-back]')) {
        history.pop();
        const prev = history[history.length - 1];
        if (prev) show(prev, { push: false });
        return;
      }
      if (t.closest('[data-dlg-close]') || t.closest('[data-dlg-done]')) return close();
      if (t.closest('[data-dlg-add]') || t.closest('[data-dlg-another]')) return startAdd();
      if (t.closest('[data-dlg-save]')) return save();
    });
    $<HTMLInputElement>('[data-expiry]').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        save();
      }
    });
    // Escape closes (native "cancel"); focus goes back to whatever opened the dialog.
    dlg.addEventListener('close', () => {
      // The page redraws on change, so the button that opened the dialog may now be hidden
      // (e.g. the callout after adding a document): then go to the explanation instead.
      const visible = (el: HTMLElement | null) => Boolean(el && document.contains(el) && el.offsetParent !== null);
      if (visible(opener)) return opener!.focus();
      const card = opener?.closest<HTMLElement>('[data-visa-card]');
      const target =
        [card?.querySelector<HTMLElement>('[data-f="why"]'), card, document.querySelector<HTMLElement>('[data-docs-manage]')].find((el) =>
          visible(el ?? null),
        ) ?? null;
      if (target) {
        if (!target.matches('button, a, input, select')) target.tabIndex = -1;
        target.focus();
      }
    });
  }

  /* ---------- Buttons anywhere on the page ---------- */
  document.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    if (t.closest('[data-docs-check]') || t.closest('[data-docs-yes]')) {
      e.preventDefault();
      return openAdd();
    }
    if (t.closest('[data-docs-manage]')) return open('list');
    const no = t.closest('[data-docs-no]') ?? t.closest('[data-docs-change]');
    if (no) {
      const dest = no.closest<HTMLElement>('[data-detail]')?.dataset.detail;
      if (!dest) return;
      setAnswer(dest, Boolean(t.closest('[data-docs-no]')));
      opts.onChange();
      // Keep keyboard focus somewhere sensible after the callout changes.
      const card = no.closest('[data-visa-card]');
      card?.querySelector<HTMLElement>(t.closest('[data-docs-no]') ? '[data-docs-change]' : '[data-docs-yes]')?.focus();
      return;
    }
    const toggle = t.closest<HTMLButtonElement>('[data-whatif-toggle]');
    if (toggle) {
      const target = document.getElementById(toggle.getAttribute('aria-controls')!);
      const openNow = toggle.getAttribute('aria-expanded') !== 'true';
      toggle.setAttribute('aria-expanded', String(openNow));
      if (target) target.hidden = !openNow;
    }
  });

  booted = {
    documents: () => docs.filter((d) => d.issuer && parseDay(d.validUntil)),
    setPassport(p) {
      passport = p;
      refreshLauncher();
    },
    openAdd,
    openList: () => open('list'),
  };
  refreshLauncher();
  return booted;
}

/** Labels used outside the dialog (planner, tiles). */
export { DOC_TYPE_LABELS };
