/**
 * Arrival cards page:
 * - "Arriving on [date]" → each row shows "Opens <date>". The date is shared with the rest of the
 *   site (localStorage "entryready:arrive").
 * - "Find a country": narrows the list as you type (country name or form name).
 * - "Only my trip" (shown only when My trip has stops): just the trip's countries, each with ITS OWN
 *   arrival date and airport from the saved trip.
 * Countries with several airports otherwise use their default airport (e.g. Bali), as the country pages do.
 */
import { computeWindow, placeFor, windowLabel, type ArrivalWindowSpec, type EntryPoint } from '../lib/arrival-window.ts';
import { ARRIVE_KEY, shortDay } from '../lib/journey.ts';
import { parseDay } from '../lib/dates.ts';
import { loadTrip } from './trip-store.ts';

type Info = { window: ArrivalWindowSpec | null; entryPoints: EntryPoint[]; defaultEntryPoint: string };
const data = JSON.parse(document.getElementById('ac-data')!.textContent!) as Record<string, Info>;
const input = document.getElementById('ac-arrive') as HTMLInputElement;
const find = document.getElementById('ac-find') as HTMLInputElement;
const status = document.querySelector<HTMLElement>('[data-ac-status]')!;
const dateHint = document.querySelector<HTMLElement>('[data-ac-date-hint]')!;
const empty = document.querySelector<HTMLElement>('[data-ac-empty]')!;
const tripWrap = document.querySelector<HTMLElement>('[data-ac-mytrip]')!;
const tripToggle = document.querySelector<HTMLButtonElement>('[data-ac-mytrip-toggle]')!;
const rows = [...document.querySelectorAll<HTMLElement>('[data-ac-row]')];

const get = () => {
  try {
    return localStorage.getItem(ARRIVE_KEY);
  } catch {
    return null;
  }
};
const saved = get();
if (saved && parseDay(saved)) input.value = saved;

// The saved trip: first stop per country (arrival date + airport).
const tripStops = new Map<string, { arrival: string; entryPointId: string | null }>();
for (const s of loadTrip().stops) {
  if (!tripStops.has(s.destinationId) && parseDay(s.arrival)) {
    tripStops.set(s.destinationId, { arrival: s.arrival, entryPointId: s.entryPointId ?? null });
  }
}
let onlyTrip = false;
if (tripStops.size > 0) {
  tripWrap.hidden = false;
  tripToggle.textContent = `Only my trip (${tripStops.size} ${tripStops.size === 1 ? 'country' : 'countries'})`;
}

/** Opening dates for each row. */
function renderDates() {
  const typed = parseDay(input.value) ? input.value : null;
  for (const el of document.querySelectorAll<HTMLElement>('[data-ac-opens]')) {
    const id = el.dataset.acOpens!;
    const info = data[id]!;
    if (!info.window) continue;
    const stop = onlyTrip ? tripStops.get(id) : undefined;
    const arrival = stop?.arrival ?? typed;
    const place = placeFor(info, stop?.entryPointId ?? null);
    const r = arrival ? computeWindow(info.window, place, { arrivalDate: arrival }) : null;
    if (r) {
      const day = parseDay(r.opensLocal.date)!;
      el.replaceChildren(
        'Opens ',
        Object.assign(document.createElement('strong'), { textContent: shortDay(day) }),
        info.entryPoints.length > 1 ? ` (${place.entry.city} time)` : '',
        stop ? ` · you arrive ${shortDay(parseDay(stop.arrival)!)}` : '',
      );
    } else el.textContent = windowLabel(info.window) ?? '';
  }
  dateHint.textContent = onlyTrip ? 'Using each arrival date from My trip.' : "We'll show the day each card opens.";
  input.disabled = onlyTrip;
}

/** Show / hide rows for the search text and "Only my trip". */
function filter() {
  const q = find.value.trim().toLowerCase();
  let shown = 0;
  for (const row of rows) {
    const ok = (!q || row.dataset.acSearch!.includes(q)) && (!onlyTrip || tripStops.has(row.dataset.acRow!));
    row.hidden = !ok;
    if (ok) shown++;
  }
  // Groups: hide empty ones, update their counts.
  for (const g of document.querySelectorAll<HTMLElement>('[data-ac-group]')) {
    const n = g.querySelectorAll('[data-ac-row]:not([hidden])').length;
    g.hidden = n === 0;
    g.querySelector('[data-ac-count]')!.textContent = `${n} ${n === 1 ? 'country' : 'countries'}`;
  }
  empty.hidden = shown > 0;
  status.textContent = q || onlyTrip ? `Showing ${shown} of ${rows.length} countries.` : '';
}

input.addEventListener('change', () => {
  try {
    if (parseDay(input.value)) localStorage.setItem(ARRIVE_KEY, input.value);
  } catch {
    /* not remembered */
  }
  renderDates();
});
find.addEventListener('input', filter);
tripToggle.addEventListener('click', () => {
  onlyTrip = !onlyTrip;
  tripToggle.setAttribute('aria-pressed', String(onlyTrip));
  renderDates();
  filter();
});
document.querySelector('[data-ac-clear]')!.addEventListener('click', () => {
  find.value = '';
  if (onlyTrip) tripToggle.click();
  else filter();
  find.focus();
});

renderDates();
filter();
