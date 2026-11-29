/**
 * ACCESSIBLE SEARCHABLE COMBOBOX (WAI-ARIA 1.2 "combobox with listbox popup").
 *
 * Upgrades every [data-picker] <select>:
 * - two groups: "Countries and territories" (A to Z), then "Other travel documents"
 *   (refugee, stateless, UN laissez-passer, BN(O)); entries with a note show it in small text
 * - type to filter by name or alias ("uk", "korea", "hong kong"); best match first
 * - ↓/↑ move through options, Enter picks the highlighted option (the top match while
 *   typing), Escape closes the list, the chevron button opens the full list
 * - the chosen value is written back to the hidden <select> and a "change" event is
 *   fired on it, so page scripts don't need to know about the combobox
 */
import { normalise } from '../lib/search.ts';

interface Item {
  value: string;
  name: string;
  aliases: string[];
  search: string[];
  /** One-line explanation (Hong Kong SAR, travel documents), or ''. */
  note: string;
  /** In the "Other travel documents" group. */
  document: boolean;
}

let counter = 0;

export function enhanceAll() {
  document.querySelectorAll<HTMLElement>('[data-picker]').forEach((wrap) => {
    if (wrap.dataset.enhanced) return;
    wrap.dataset.enhanced = '1';
    enhance(wrap, wrap.querySelector<HTMLSelectElement>('select[data-picker-select]')!);
  });
}

function enhance(wrap: HTMLElement, select: HTMLSelectElement) {
  const n = ++counter;
  const listId = `combo-list-${n}`;
  const statusId = `combo-status-${n}`;

  // Read the options once (the <select> is already A to Z; sort again to be safe).
  const byValue = new Map<string, Item>();
  for (const opt of select.querySelectorAll('option')) {
    if (!opt.value || byValue.has(opt.value)) continue; // the empty "choose" option is not a passport
    const aliases = (opt.dataset.aliases ?? '').split('|').filter(Boolean);
    const name = opt.textContent!.trim();
    const document = (opt.parentElement as HTMLOptGroupElement | null)?.label === 'Other travel documents';
    byValue.set(opt.value, { value: opt.value, name, aliases, search: [name, ...aliases].map(normalise), note: opt.dataset.note ?? '', document });
  }
  const sortAZ = (a: Item, b: Item) => a.name.localeCompare(b.name, 'en');
  const countryItems = [...byValue.values()].filter((i) => !i.document).sort(sortAZ);
  const documentItems = [...byValue.values()].filter((i) => i.document);
  const allItems = [...countryItems, ...documentItems];
  const noteEl = wrap.querySelector<HTMLElement>('[data-picker-note]');
  const showNote = () => {
    if (!noteEl) return;
    const n = byValue.get(select.value)?.note ?? '';
    noteEl.textContent = n;
    noteEl.hidden = !n;
  };

  // Build the combobox. The <label for=…> now points to the text input.
  const inputId = select.id;
  select.id = `${inputId}-native`;
  select.hidden = true;
  select.tabIndex = -1;

  const box = document.createElement('div');
  box.className = 'combo';
  box.innerHTML = `
    <input type="text" class="combo-input" id="${inputId}" role="combobox" aria-autocomplete="list"
      aria-expanded="false" aria-controls="${listId}" aria-describedby="${statusId}" autocomplete="off"
      autocapitalize="off" spellcheck="false" />
    <button type="button" class="combo-toggle" tabindex="-1" aria-label="Show all passports" aria-controls="${listId}" aria-expanded="false">
      <svg aria-hidden="true" focusable="false" width="16" height="16" viewBox="0 0 16 16"><path d="M3 6l5 5 5-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
    </button>
    <div class="combo-list" id="${listId}" role="listbox" hidden></div>
    <p class="sr-only" id="${statusId}" aria-live="polite"></p>`;
  select.after(box);
  const input = box.querySelector<HTMLInputElement>('input')!;
  // An empty "choose" option (e.g. "Type your passport") becomes the input's placeholder.
  const emptyOption = select.querySelector<HTMLOptionElement>('option[value=""]');
  if (emptyOption) input.placeholder = emptyOption.textContent!.trim();
  const toggle = box.querySelector<HTMLButtonElement>('button')!;
  const list = box.querySelector<HTMLDivElement>('[role="listbox"]')!;
  const status = box.querySelector<HTMLElement>(`#${statusId}`)!;
  const labelEl = wrap.querySelector('label');
  if (labelEl) list.setAttribute('aria-label', labelEl.textContent!.trim());

  let options: HTMLDivElement[] = [];
  let active = -1;

  const current = () => byValue.get(select.value);
  const showCurrent = () => {
    input.value = current()?.name ?? '';
  };

  /** Matching items, best first: exact name/alias ("uk" → United Kingdom), name starts with, word starts with, contains. */
  function matches(q: string): Item[] {
    const query = normalise(q);
    const scored: [number, Item][] = [];
    for (const item of allItems) {
      let score = -1;
      if (item.search.some((a) => a === query)) score = 0;
      else if (item.search[0]!.startsWith(query)) score = 1;
      else if (item.search.some((s) => s.split(' ').some((w) => w.startsWith(query)))) score = 2;
      else if (item.search.some((s) => s.includes(query))) score = 3;
      if (score >= 0) scored.push([score, item]);
    }
    return scored.sort((a, b) => a[0] - b[0] || a[1].name.localeCompare(b[1].name)).map(([, i]) => i);
  }

  /** One option row (name, matched alias, note). */
  function optionEl(item: Item, q: string): HTMLDivElement {
    const li = document.createElement('div');
    li.className = 'combo-option';
    li.id = `${listId}-${item.value}`;
    li.setAttribute('role', 'option');
    li.dataset.value = item.value;
    li.setAttribute('aria-selected', String(item.value === select.value));
    const name = document.createElement('span');
    name.textContent = item.name;
    li.append(name);
    // Show the alias that matched, e.g. "United Kingdom (UK)".
    const alias = q && !item.search[0]!.includes(q) ? item.aliases.find((a) => normalise(a).includes(q)) : undefined;
    if (alias) {
      const hint = document.createElement('span');
      hint.className = 'combo-alias';
      hint.textContent = ` (${alias})`;
      name.append(hint);
    }
    if (item.note) {
      const n = document.createElement('span');
      n.className = 'combo-note';
      n.textContent = item.note;
      li.append(n);
    }
    li.addEventListener('mousedown', (e) => e.preventDefault()); // keep focus in the input
    li.addEventListener('click', () => choose(item.value));
    options.push(li);
    return li;
  }

  /** Draw the list: two groups A to Z, or the matches (best first) while typing. */
  function render(query: string) {
    list.innerHTML = '';
    options = [];
    const q = normalise(query);
    if (query.trim()) {
      const items = matches(query);
      for (const item of items) list.append(optionEl(item, q));
      status.textContent = items.length ? `${items.length} result${items.length === 1 ? '' : 's'} available.` : 'No matches.';
      if (!items.length) {
        const empty = document.createElement('div');
        empty.className = 'combo-empty';
        empty.textContent = 'No passport matches. Try another spelling, or the country name in English.';
        list.append(empty);
      }
      return;
    }
    for (const [title, items] of [
      ['Countries and territories', countryItems],
      ['Other travel documents', documentItems],
    ] as const) {
      if (!items.length) continue;
      const group = document.createElement('div');
      group.setAttribute('role', 'group');
      group.setAttribute('aria-label', title);
      const heading = document.createElement('div');
      heading.className = 'combo-group';
      heading.setAttribute('aria-hidden', 'true');
      heading.textContent = title;
      group.append(heading, ...items.map((i) => optionEl(i, '')));
      list.append(group);
    }
    status.textContent = `${allItems.length} passports and travel documents.`;
  }

  function open(query = '') {
    render(query);
    list.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    toggle.setAttribute('aria-expanded', 'true');
    // Start on the current choice when browsing, on the best match when searching.
    const start = query.trim() ? 0 : Math.max(0, options.findIndex((o) => o.dataset.value === select.value));
    setActive(options.length ? start : -1);
  }

  function close() {
    list.hidden = true;
    input.setAttribute('aria-expanded', 'false');
    toggle.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
    active = -1;
  }

  function setActive(i: number) {
    options[active]?.classList.remove('is-active');
    active = i;
    const el = options[i];
    if (!el) {
      input.removeAttribute('aria-activedescendant');
      return;
    }
    el.classList.add('is-active');
    input.setAttribute('aria-activedescendant', el.id);
    el.scrollIntoView({ block: 'nearest' });
  }

  function choose(value: string) {
    const changed = value !== select.value;
    select.value = value;
    showCurrent();
    showNote();
    close();
    if (changed) select.dispatchEvent(new Event('change', { bubbles: true }));
  }

  input.addEventListener('focus', () => input.select());
  input.addEventListener('click', () => {
    if (list.hidden) open();
  });
  input.addEventListener('input', () => open(input.value));
  input.addEventListener('blur', () => {
    close();
    showCurrent();
  });
  input.addEventListener('keydown', (e) => {
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        if (list.hidden) open(input.value === current()?.name ? '' : input.value);
        else setActive(Math.min(options.length - 1, active + 1));
        break;
      case 'ArrowUp':
        e.preventDefault();
        if (list.hidden) open();
        else setActive(Math.max(0, active - 1));
        break;
      case 'Enter':
        if (!list.hidden && options[active]) {
          e.preventDefault();
          choose(options[active]!.dataset.value!);
        } else if (list.hidden && input.value.trim() && input.value !== current()?.name) {
          // Typed text with the list closed: pick the top match.
          const top = matches(input.value)[0];
          if (top) {
            e.preventDefault();
            choose(top.value);
          }
        }
        break;
      case 'Escape':
        if (!list.hidden) {
          e.preventDefault();
          close();
          showCurrent();
          input.select();
        }
        break;
      case 'Tab':
        if (!list.hidden && options[active] && input.value !== current()?.name) choose(options[active]!.dataset.value!);
        break;
    }
  });
  toggle.addEventListener('mousedown', (e) => e.preventDefault());
  toggle.addEventListener('click', () => {
    if (list.hidden) {
      input.focus();
      open();
    } else close();
  });
  // If another script changes the select (e.g. restoring a saved choice), show it.
  select.addEventListener('change', () => {
    showCurrent();
    showNote();
  });
  showCurrent();
  showNote();
}
