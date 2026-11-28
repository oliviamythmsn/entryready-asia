/**
 * ACCESSIBLE SEARCHABLE COMBOBOX (WAI-ARIA 1.2 "combobox with listbox popup").
 *
 * Upgrades every [data-picker] <select>:
 * - type to filter by name or alias ("uk", "korea", "hong kong")
 * - ↓/↑ move through options, Enter chooses, Escape closes (or clears the search)
 * - the chosen value is written back to the hidden <select> and a "change" event is
 *   fired on it, so page scripts don't need to know about the combobox
 */
import { normalise } from '../lib/search.ts';

interface Item {
  value: string;
  name: string;
  aliases: string[];
  search: string[];
  popular: boolean;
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

  // Read the options once. Popular passports appear twice in the <select> (under "Popular"
  // and under "All"); keep one item per passport and remember which are popular.
  const byValue = new Map<string, Item>();
  const popularOrder: string[] = [];
  for (const opt of select.querySelectorAll('option')) {
    const inPopular = (opt.parentElement as HTMLOptGroupElement).label === 'Popular';
    if (inPopular) popularOrder.push(opt.value);
    if (byValue.has(opt.value)) continue;
    const aliases = (opt.dataset.aliases ?? '').split('|').filter(Boolean);
    const name = opt.textContent!.trim();
    byValue.set(opt.value, { value: opt.value, name, aliases, search: [name, ...aliases].map(normalise), popular: inPopular });
  }
  const allItems = [...byValue.values()].sort((a, b) => a.name.localeCompare(b.name));
  const popularItems = popularOrder.map((v) => byValue.get(v)!);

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
    <button type="button" class="combo-toggle" tabindex="-1" aria-label="Show all options" aria-controls="${listId}">
      <span aria-hidden="true">▾</span>
    </button>
    <div class="combo-list" id="${listId}" role="listbox" hidden></div>
    <p class="sr-only" id="${statusId}" aria-live="polite"></p>`;
  select.after(box);
  const input = box.querySelector<HTMLInputElement>('input')!;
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

  function render(query: string) {
    list.innerHTML = '';
    options = [];
    const addGroup = (title: string, groupItems: Item[]) => {
      if (!groupItems.length) return;
      const group = document.createElement('div');
      group.setAttribute('role', 'group');
      group.setAttribute('aria-label', title);
      const heading = document.createElement('div');
      heading.className = 'combo-group';
      heading.setAttribute('aria-hidden', 'true');
      heading.textContent = title;
      group.append(heading);
      for (const item of groupItems) {
        const li = document.createElement('div');
        li.className = 'combo-option';
        li.id = `${listId}-${title === 'Popular' ? 'p' : 'a'}-${item.value}`;
        li.setAttribute('role', 'option');
        li.dataset.value = item.value;
        li.setAttribute('aria-selected', String(item.value === select.value));
        li.textContent = item.name;
        // Show the alias that matched, e.g. "United Kingdom (UK)".
        const q = normalise(query);
        const alias = q && !item.search[0]!.includes(q) ? item.aliases.find((a) => normalise(a).includes(q)) : undefined;
        if (alias) {
          const hint = document.createElement('span');
          hint.className = 'combo-alias';
          hint.textContent = ` (${alias})`;
          li.append(hint);
        }
        li.addEventListener('mousedown', (e) => e.preventDefault()); // keep focus in the input
        li.addEventListener('click', () => choose(item.value));
        group.append(li);
        options.push(li);
      }
      list.append(group);
    };

    if (query.trim()) {
      const found = matches(query);
      addGroup('Matches', found);
      status.textContent = found.length ? `${found.length} result${found.length === 1 ? '' : 's'} available.` : 'No matches.';
      if (!found.length) {
        const empty = document.createElement('div');
        empty.className = 'combo-empty';
        empty.textContent = 'No passport matches. Try another spelling, or the country name in English.';
        list.append(empty);
      }
    } else {
      addGroup('Popular', popularItems);
      addGroup('All passports and travel documents', allItems);
      status.textContent = '';
    }
  }

  function open(query = '') {
    render(query);
    list.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    // Start on the current choice when browsing, on the best match when searching.
    const start = query.trim() ? 0 : Math.max(0, options.findIndex((o) => o.dataset.value === select.value));
    setActive(options.length ? start : -1);
  }

  function close() {
    list.hidden = true;
    input.setAttribute('aria-expanded', 'false');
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
  select.addEventListener('change', showCurrent);
  showCurrent();
}
