/**
 * Arrival cards page: "Arriving on [date]" → each card shows "File from <date>".
 * The date is shared with the rest of the site (localStorage "entryready:arrive").
 * Countries with several airports use their default airport (e.g. Bali), as the country pages do.
 */
import { computeWindow, placeFor, windowLabel, type ArrivalWindowSpec, type EntryPoint } from '../lib/arrival-window.ts';
import { ARRIVE_KEY, shortDay } from '../lib/journey.ts';
import { parseDay } from '../lib/dates.ts';

type Info = { window: ArrivalWindowSpec | null; entryPoints: EntryPoint[]; defaultEntryPoint: string };
const data = JSON.parse(document.getElementById('ac-data')!.textContent!) as Record<string, Info>;
const input = document.getElementById('ac-arrive') as HTMLInputElement;
const get = () => {
  try {
    return localStorage.getItem(ARRIVE_KEY);
  } catch {
    return null;
  }
};
const saved = get();
if (saved && parseDay(saved)) input.value = saved;

function render() {
  const arrival = parseDay(input.value) ? input.value : null;
  for (const el of document.querySelectorAll<HTMLElement>('[data-ac-opens]')) {
    const info = data[el.dataset.acOpens!]!;
    if (!info.window) continue;
    const place = placeFor(info, null);
    const r = arrival ? computeWindow(info.window, place, { arrivalDate: arrival }) : null;
    if (r) {
      const day = parseDay(r.opensLocal.date)!;
      el.replaceChildren('File from ', Object.assign(document.createElement('strong'), { textContent: shortDay(day) }), info.entryPoints.length > 1 ? ` (${place.entry.city} time)` : '');
    } else el.textContent = windowLabel(info.window) ?? '';
  }
}

input.addEventListener('change', () => {
  try {
    if (parseDay(input.value)) localStorage.setItem(ARRIVE_KEY, input.value);
  } catch {
    /* not remembered */
  }
  render();
});
render();
