/**
 * Phones: a sticky bottom bar "My trip (N stops) →" once the saved trip has at least one stop.
 * Hidden on the My trip page itself. CSS shows it only on narrow screens.
 * Pages call refreshTripBar() after "Add to my trip".
 */
import { loadTrip } from './trip-store.ts';

export function refreshTripBar() {
  const bar = document.querySelector<HTMLElement>('[data-trip-bar]');
  if (!bar) return;
  const n = loadTrip().stops.filter((s) => s.destinationId).length;
  bar.hidden = n === 0 || location.pathname.startsWith('/my-trip');
  bar.querySelector('[data-trip-count]')!.textContent = String(n);
  bar.querySelector('[data-trip-word]')!.textContent = n === 1 ? 'stop' : 'stops';
  document.body.classList.toggle('has-trip-bar', !bar.hidden);
}

export function initTripBar() {
  refreshTripBar();
  // Another tab changed the trip.
  window.addEventListener('storage', (e) => {
    if (e.key === 'entryready:trip') refreshTripBar();
  });
}
