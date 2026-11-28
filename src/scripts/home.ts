/**
 * Browser code for the home page.
 * - Passport picker: re-resolves every destination for the chosen passport (src/lib/policy.ts)
 *   and refills the tiles and Visa cards; remembered on this device
 * - Tiles: a click selects the country and shows its detail cards (the tile is still a real link)
 * - "Other visas and residence" (docs-controller.ts): saved documents (this browser only) can
 *   change a country's result; tiles show "With your …", Visa cards say why
 * - Trip preview: the saved trip from the planner, or an example trip
 */
import { buildChecklist, isCompleteStop, type TripStop } from '../lib/checklist.ts';
import { addDays, toDay, todayDay } from '../lib/dates.ts';
import { getResult } from '../lib/documents.ts';
import type { ClientData } from '../data/planner-data.ts';
import { clientPairPath, namesFrom, schengenFrom } from '../data/planner-data.ts';
import { initDocsController } from './docs-controller.ts';
import { getSavedPassport, savePassport } from './passport-store.ts';
import { loadTrip } from './trip-store.ts';
import { renderStopCards } from './trip-render.ts';
import { fillDetail, fillTile } from './rule-view.ts';

const DEST_KEY = 'entryready:destination';

const data = JSON.parse(document.getElementById('planner-data')!.textContent!) as ClientData;
const passportsById = new Map(data.passports.map((p) => [p.id, p]));
const today = toDay(todayDay());
const names = namesFrom(data.passports);
const schengen = schengenFrom(data.passports);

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

/* ---------- Passport + other visas or residence ---------- */

const picker = document.querySelector<HTMLSelectElement>('.hero [data-picker] select')!;
const params = new URL(location.href).searchParams;

const currentPassport = () => passportsById.get(picker.value) ?? data.passports[0]!;

/** Re-resolve every destination for the chosen passport and the traveller's documents. */
function applyPassport() {
  const passport = currentPassport();
  const documents = docsUI?.documents() ?? [];
  for (const dest of Object.values(data.destinations)) {
    // No arrival date on the home page, so documents are checked against today.
    const ev = getResult(passport, dest, documents, null, { today, names, schengen });
    const href = clientPairPath(passport.slug, dest.id);
    document.querySelectorAll<HTMLAnchorElement>(`a[data-tile="${CSS.escape(dest.id)}"]`).forEach((tile) => {
      fillTile(tile, ev);
      tile.href = href;
    });
    const detail = document.querySelector<HTMLElement>(`[data-detail="${CSS.escape(dest.id)}"]`);
    if (detail) fillDetail(detail, ev, passport, dest.name, href, names, { destId: dest.id, hasDocuments: documents.length > 0 });
  }
  renderTrip();
}

// A passport in the address (?passport=in, from "Add it?" on a country page) wins over the saved one.
const fromUrl = params.get('passport');
const savedPassport = fromUrl && passportsById.has(fromUrl) ? fromUrl : getSavedPassport();
if (savedPassport && passportsById.has(savedPassport)) {
  picker.value = savedPassport;
  picker.dispatchEvent(new Event('change')); // lets the combobox show the saved name
  if (fromUrl) savePassport(savedPassport);
}

const docsUI = initDocsController({ data, passport: currentPassport(), onChange: () => applyPassport() });
picker.addEventListener('change', () => {
  savePassport(picker.value);
  docsUI?.setPassport(currentPassport());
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

/** An example trip (Bangkok → Hanoi → Tokyo) starting about ten weeks from today, so nothing is overdue. */
function exampleTrip(): TripStop[] {
  let day = addDays(todayDay(), 70);
  return (
    [
      ['thailand', 4],
      ['vietnam', 4],
      ['japan', 5],
    ] as const
  )
    .filter(([id]) => data.destinations[id])
    .map(([destinationId, nights], i) => {
      const stop = { id: `example-${i}`, destinationId, arrival: toDay(day), nights };
      day = addDays(day, nights);
      return stop;
    });
}

/** The saved trip (same storage and cards as the trip planner), or an example. */
function renderTrip() {
  const saved = loadTrip();
  const complete = saved.stops.filter((s) => isCompleteStop(s, data.destinations));
  const stops = complete.length ? complete : exampleTrip();
  const route = stops.map((s) => data.destinations[s.destinationId]!.mainCity).join(' → ');
  tripHeading.textContent = `${complete.length ? 'Your trip' : 'Example trip'}: ${route}`;
  tripIntro.textContent = complete.length
    ? 'From the trip you saved in the trip planner, on this device.'
    : 'An example to show how it works. Open the trip planner to make your own; it is saved on this device only.';

  const passport = currentPassport();
  const tasks = buildChecklist({
    passport,
    documents: docsUI?.documents() ?? [],
    names,
    schengen,
    stops,
    destinations: data.destinations,
    passportExpiry: complete.length ? saved.passportExpiry || null : null,
    today: todayDay(),
  });
  renderStopCards(tripCards, stops, tasks, data.destinations, {
    pageHref: (destId) => clientPairPath(passport.slug, destId),
  });
}

applyPassport();
// Old links (?documents=open) open the guided steps.
if (params.get('documents') === 'open') docsUI.openAdd();
