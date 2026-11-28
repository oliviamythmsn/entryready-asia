/**
 * The small "when can I file?" calculator inside each arrival card (ArrivalWindow.astro).
 * Arrival date + optional landing time + (several airports) the arrival airport →
 * "You can file from Mon 8 Dec, Singapore time (UTC+8)". The airport choice is remembered
 * on this device (localStorage "entryready:airports"); nothing is sent anywhere.
 */
import { computeWindow, formatOpening, placeFor, type ArrivalWindowSpec, type EntryPoint } from '../lib/arrival-window.ts';

const KEY = 'entryready:airports';
const loadAirports = (): Record<string, string> => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {};
  } catch {
    return {};
  }
};

for (const box of document.querySelectorAll<HTMLElement>('[data-window-calc]')) {
  if (box.dataset.ready) continue;
  box.dataset.ready = '1';
  const data = JSON.parse(box.querySelector('script')!.textContent!) as {
    window: ArrivalWindowSpec;
    entryPoints: EntryPoint[];
    defaultEntryPoint: string;
  };
  const destId = box.dataset.dest!;
  const airport = box.querySelector<HTMLSelectElement>('[data-calc="airport"]');
  const date = box.querySelector<HTMLInputElement>('[data-calc="date"]')!;
  const time = box.querySelector<HTMLInputElement>('[data-calc="time"]')!;
  const result = box.querySelector<HTMLElement>('[data-calc="result"]')!;
  const small = box.querySelector<HTMLElement>('[data-calc="small"]')!;

  const saved = loadAirports()[destId];
  if (airport && saved && data.entryPoints.some((e) => e.id === saved)) airport.value = saved;

  const update = () => {
    if (airport) {
      try {
        localStorage.setItem(KEY, JSON.stringify({ ...loadAirports(), [destId]: airport.value }));
      } catch {
        /* not remembered */
      }
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date.value)) {
      result.textContent = 'Enter your arrival date to see the exact opening date.';
      small.hidden = true;
      return;
    }
    const place = placeFor(data, airport?.value);
    const r = computeWindow(data.window, place, { arrivalDate: date.value, arrivalTime: time.value || null })!;
    result.textContent = `You can file from ${formatOpening(r, place)}.`;
    const notes = [...(r.approximate ? [`Approximate: ${r.assumption}.`] : []), ...r.toConfirm.map((t) => `${t}.`)];
    small.textContent = notes.join(' ');
    small.hidden = notes.length === 0;
  };
  for (const el of [airport, date, time]) el?.addEventListener('input', update);
  update();
}
