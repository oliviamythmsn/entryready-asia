/**
 * Browser code for the home page.
 * - Passport picker: re-resolves every destination for the chosen passport (src/lib/policy.ts)
 *   and refills the tiles and Visa cards; remembered on this device
 * - Tiles: a click selects the country and shows its detail cards (the tile is still a real link)
 * - "I also hold": shows matching concessions in the Visa cards
 * - Trip preview: the saved trip from the planner, or an example trip
 */
import { buildChecklist, type ChecklistTask, type TripStop } from '../lib/checklist.ts';
import { addDays, formatDay, formatShort, parseDay, toDay, todayDay } from '../lib/dates.ts';
import { resolveRule, concessionsFor } from '../lib/policy.ts';
import { EXTRA_DOCS } from '../lib/extra-docs.ts';
import type { ClientData } from '../data/planner-data.ts';
import { clientPairPath } from '../data/planner-data.ts';
import { getSavedPassport, savePassport } from './passport-store.ts';
import { initToggles } from './toggles.ts';
import { fillDetail, fillTile } from './rule-view.ts';

const DEST_KEY = 'entryready:destination';
const EXTRA_KEY = 'entryready:extra';
const TRIP_KEY = 'entryready:trip';

const data = JSON.parse(document.getElementById('planner-data')!.textContent!) as ClientData;
const passportsById = new Map(data.passports.map((p) => [p.id, p]));
const today = toDay(todayDay());

const store = {
  get(key: string): string | null {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set(key: string, value: string) {
    try {
      localStorage.setItem(key, value);
    } catch {
      /* storage unavailable */
    }
  },
};

/* ---------- Passport + "I also hold" ---------- */

const picker = document.querySelector<HTMLSelectElement>('.hero [data-picker] select')!;
const extraPicker = document.querySelector<HTMLSelectElement>('[data-extra-picker]')!;
const extraNote = document.querySelector<HTMLElement>('[data-extra-note]')!;
const extraResult = document.querySelector<HTMLElement>('[data-extra-result]')!;

const currentPassport = () => passportsById.get(picker.value) ?? data.passports[0]!;

/** Re-resolve every destination for the chosen passport and extra document. */
function applyPassport() {
  const passport = currentPassport();
  const extra = extraPicker.value;
  let withConcession = 0;
  for (const dest of Object.values(data.destinations)) {
    const rule = resolveRule(dest, passport, today);
    const href = clientPairPath(passport.slug, dest.id);
    document.querySelectorAll<HTMLAnchorElement>(`a[data-tile="${CSS.escape(dest.id)}"]`).forEach((tile) => {
      fillTile(tile, rule);
      tile.href = href;
    });
    const concessions = extra ? concessionsFor(dest, passport, today, extra) : [];
    if (concessions.length) withConcession++;
    const detail = document.querySelector<HTMLElement>(`[data-detail="${CSS.escape(dest.id)}"]`);
    if (detail) fillDetail(detail, rule, passport, dest.name, href, concessions);
  }
  // "I also hold" note
  extraNote.hidden = !extra;
  if (extra) {
    const label = EXTRA_DOCS.find((d) => d.id === extra)?.label.replace(/^A /, 'a ') ?? '';
    extraResult.textContent = withConcession
      ? `Holding ${label} changes the rules for ${withConcession} countr${withConcession === 1 ? 'y' : 'ies'} with your passport: see the Visa card.`
      : `We have no special rules recorded for ${passport.name} passports with ${label}.`;
  }
  renderTrip();
}

const savedPassport = getSavedPassport();
if (savedPassport && passportsById.has(savedPassport)) {
  picker.value = savedPassport;
  picker.dispatchEvent(new Event('change')); // lets the combobox show the saved name
}
picker.addEventListener('change', () => {
  savePassport(picker.value);
  applyPassport();
});

const savedExtra = store.get(EXTRA_KEY);
if (savedExtra && [...extraPicker.options].some((o) => o.value === savedExtra)) extraPicker.value = savedExtra;
extraPicker.addEventListener('change', () => {
  store.set(EXTRA_KEY, extraPicker.value);
  applyPassport();
});

/* ---------- Destination tiles ---------- */

function selectDestination(id: string, { scroll = false } = {}) {
  if (!document.querySelector(`[data-detail="${CSS.escape(id)}"]`)) return;
  document.querySelectorAll<HTMLAnchorElement>('a[data-tile]').forEach((tile) => {
    if (tile.dataset.tile === id) tile.setAttribute('aria-current', 'true');
    else tile.removeAttribute('aria-current');
  });
  let shown: HTMLElement | null = null;
  document.querySelectorAll<HTMLElement>('[data-detail]').forEach((el) => {
    el.hidden = el.dataset.detail !== id;
    if (!el.hidden) shown = el;
  });
  store.set(DEST_KEY, id);
  if (scroll && shown) {
    const target = shown as HTMLElement;
    // Move keyboard/screen-reader focus to the new details; on phones also scroll to them.
    target.focus({ preventScroll: true });
    if (window.matchMedia('(max-width: 719px)').matches) {
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }
}

document.querySelectorAll<HTMLAnchorElement>('a[data-tile]').forEach((tile) => {
  tile.addEventListener('click', (event) => {
    // Let Ctrl/Cmd/Shift-click open the full page in a new tab as usual.
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    event.preventDefault();
    selectDestination(tile.dataset.tile!, { scroll: true });
  });
});

const savedDest = store.get(DEST_KEY);
if (savedDest) selectDestination(savedDest);

/* ---------- Trip preview ---------- */

const tripCards = document.querySelector<HTMLUListElement>('[data-trip-cards]')!;
const tripHeading = document.getElementById('trip-heading')!;
const tripIntro = document.querySelector<HTMLElement>('[data-trip-intro]')!;

/** The saved trip from the planner, if it has at least one complete stop. */
function savedTrip(): { stops: TripStop[]; expiry: string } | null {
  try {
    const trip = JSON.parse(store.get(TRIP_KEY) ?? 'null') as { stops: TripStop[]; expiry: string } | null;
    const complete = trip?.stops?.filter((s) => data.destinations[s.destinationId] && parseDay(s.arrival)) ?? [];
    return complete.length ? { stops: complete, expiry: trip!.expiry ?? '' } : null;
  } catch {
    return null;
  }
}

/** An example trip starting about ten weeks from today (so no task is already overdue). */
function exampleTrip(): TripStop[] {
  const ids = Object.keys(data.destinations).slice(0, 3);
  const nights = [3, 5, 6];
  let day = addDays(todayDay(), 70);
  return ids.map((id, i) => {
    const stop = { destinationId: id, arrival: toDay(day), nights: nights[i] ?? 4 };
    day = addDays(day, stop.nights);
    return stop;
  });
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text; // textContent: never injects HTML
  return node;
}

function renderTrip() {
  const saved = savedTrip();
  const stops = saved?.stops ?? exampleTrip();
  const ordered = [...stops].sort((a, b) => a.arrival.localeCompare(b.arrival));
  const route = ordered.map((s) => data.destinations[s.destinationId]!.mainCity).join(' → ');
  tripHeading.textContent = `${saved ? 'Your trip' : 'Example trip'}: ${route}`;
  tripIntro.textContent = saved
    ? 'From the trip you saved in the trip planner, on this device.'
    : 'An example to show how it works. Open the trip planner to make your own; it is saved on this device only.';

  const tasks = buildChecklist({
    passport: currentPassport(),
    stops: ordered,
    destinations: data.destinations,
    passportExpiry: saved?.expiry || null,
    today: todayDay(),
  });

  tripCards.innerHTML = '';
  for (const stop of ordered) {
    const dest = data.destinations[stop.destinationId]!;
    const arrival = parseDay(stop.arrival)!;
    const leave = addDays(arrival, stop.nights);
    const li = el('li', 'stop-card');

    const head = el('div', 'stop-card-head');
    head.append(
      el('h3', '', dest.mainCity),
      el('p', '', `${dest.name} · ${formatShort(arrival)} – ${formatDay(leave)} · ${stop.nights} nights`),
    );

    const body = el('div', 'stop-card-body');
    const list = el('ul', 'check-list');
    const mine = tasks.filter((t: ChecklistTask) => t.destinationId === dest.id);
    for (const t of mine) {
      const item = el('li', 'check-item');
      const date = el('span', 'check-date', formatShort(parseDay(t.date)!));
      const text = el('div');
      const title = t.title.replace(`${dest.name}: `, '');
      const capitalised = title.charAt(0).toUpperCase() + title.slice(1);
      text.append(el('p', 'check-title', (t.kind === 'warning' ? '⚠ ' : '') + capitalised));
      text.append(el('p', 'check-detail', t.detail));
      if (t.overdue) text.append(el('span', 'tag tag--overdue', 'Overdue'));
      if (!t.verified) text.append(el('span', 'badge badge--unverified', '⚠ Not yet verified'));
      item.append(date, text);
      list.append(item);
    }
    if (!mine.length) list.append(el('li', 'check-item', 'Nothing to do before arrival.'));
    body.append(list);

    // "Remind me" toggle (saved on this device; reminders are not live yet).
    const wrap = el('div');
    const btn = el('button', 'btn btn--outline btn--small toggle', 'Remind me');
    btn.type = 'button';
    btn.setAttribute('aria-pressed', 'false');
    btn.dataset.toggle = `remind:${dest.id}:${stop.arrival}`;
    btn.setAttribute('aria-label', `Remind me about ${dest.name}`);
    wrap.append(btn, el('p', 'field-hint', 'Coming soon: reminders aren\'t live yet. Your choice is saved on this device.'));
    body.append(wrap);

    li.append(head, body);
    tripCards.append(li);
  }
  initToggles(tripCards);
}

applyPassport();
