/**
 * Fills a "Where in <country> are you landing?" <select> in the browser: airports grouped by time
 * zone (<optgroup>), then "Somewhere else / not sure yet" (the safe choice, UNSURE_ENTRY).
 * The country page builds the same list at build time (src/pages/[slug]/[destination].astro).
 */
import { airportGroups, UNSURE_ENTRY, type EntryPoint } from '../lib/arrival-window.ts';

export function fillAirportSelect(select: HTMLSelectElement, dest: { entryPoints: EntryPoint[]; defaultEntryPoint: string }, selected: string) {
  const groups = airportGroups(dest).map((g) => {
    const og = document.createElement('optgroup');
    og.label = g.label;
    og.append(...g.entries.map((e) => new Option(`${e.city} (${e.iata})`, e.id, false, e.id === selected)));
    return og;
  });
  select.replaceChildren(...groups, new Option('Somewhere else / not sure yet', UNSURE_ENTRY, false, selected === UNSURE_ENTRY));
}

/** Is this a valid choice for the country (one of its airports, or "not sure yet")? */
export const isAirportChoice = (dest: { entryPoints: EntryPoint[] }, id: string | undefined | null) =>
  id === UNSURE_ENTRY || dest.entryPoints.some((e) => e.id === id);
