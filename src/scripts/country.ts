/**
 * Country page (src/pages/[slug]/[destination].astro): the dated parts of the journey.
 * - Arrival date from ?arrive=YYYY-MM-DD, else the saved one (localStorage "entryready:arrive"),
 *   else asked inline ("When do you arrive?"). Changing it updates every date on the page.
 * - "Your things to do", the apply-by date, the arrival card's real opening date, the primary link
 * - Airport choice for countries with several (remembered in "entryready:airports")
 * - "Add to my trip"
 * - When saved visas / residence cards change the result (pair.ts), the verdict follows.
 */
import { answerSteps, applyBy, cardOpens, shortDay, primaryLink, ARRIVE_KEY, APPLY_BEFORE, type JourneyDest, type JourneyRule, type Step } from '../lib/journey.ts';
import { verdict } from '../lib/status.ts';
import { parseDay } from '../lib/dates.ts';
import { linkDomain } from '../lib/links.ts';
import { chipHtml } from './rule-view.ts';
import { addStopToTrip } from './trip-store.ts';
import { refreshTripBar } from './trip-bar.ts';
import { MAX_TRIP_STOPS } from '../config.ts';

interface PageData {
  passportId: string;
  passportSlug: string;
  rule: JourneyRule;
  dest: JourneyDest;
}
const el = document.getElementById('country-data');
if (el) {
  const page = JSON.parse(el.textContent!) as PageData;
  let rule: JourneyRule = page.rule;
  const $ = <T extends HTMLElement>(name: string) => document.querySelector<T>(`[data-j="${name}"]`);
  const store = {
    get: (k: string) => {
      try {
        return localStorage.getItem(k);
      } catch {
        return null;
      }
    },
    set: (k: string, v: string) => {
      try {
        if (v) localStorage.setItem(k, v);
        else localStorage.removeItem(k);
      } catch {
        /* not remembered */
      }
    },
  };
  const AIRPORTS = 'entryready:airports';
  const airports = (): Record<string, string> => {
    try {
      return JSON.parse(store.get(AIRPORTS) ?? '{}') ?? {};
    } catch {
      return {};
    }
  };

  // Remember the last viewed country (the trip planner prefills its first stop with it).
  store.set('entryready:destination', page.dest.id);
  const dateInput = document.getElementById('arrive-input') as HTMLInputElement;
  const fromUrl = new URL(location.href).searchParams.get('arrive');
  const valid = (d: string | null) => Boolean(d && /^\d{4}-\d{2}-\d{2}$/.test(d) && parseDay(d));
  let arrival: string | null = valid(fromUrl) ? fromUrl : valid(store.get(ARRIVE_KEY)) ? store.get(ARRIVE_KEY) : null;
  if (arrival && fromUrl === arrival) store.set(ARRIVE_KEY, arrival);
  if (arrival) dateInput.value = arrival;

  const airportSelect = $<HTMLSelectElement>('airport');
  const savedAirport = airports()[page.dest.id];
  if (airportSelect && savedAirport && page.dest.entryPoints.some((e) => e.id === savedAirport)) airportSelect.value = savedAirport;
  const entryPoint = () => airportSelect?.value ?? null;

  const renderParts = (li: HTMLElement, s: Step) => {
    for (const p of s.parts) {
      if (p.strong) {
        const b = document.createElement('strong');
        b.textContent = p.text;
        li.append(b);
      } else li.append(p.text);
    }
  };

  function render() {
    // Verdict + chip (may change when saved documents apply).
    $('verdict')!.textContent = verdict(rule);
    $('chip')!.innerHTML = chipHtml(rule.status, true);
    // Steps.
    const list = $('steps')!;
    list.replaceChildren(
      ...answerSteps(rule, page.dest, arrival, entryPoint()).map((s) => {
        const li = document.createElement('li');
        renderParts(li, s);
        return li;
      }),
    );
    $('date-hint')!.textContent = arrival ? 'Dates are worked out from this day.' : 'Add your date to see exact days.';
    // Primary link.
    const primary = primaryLink(rule, page.dest);
    const a = $<HTMLAnchorElement>('primary')!;
    a.href = primary.url;
    const [before, after] = primary.text.split(linkDomain(primary.url));
    const span = a.querySelector('span:not(.sr-only)')!;
    span.replaceChildren(before ?? '', Object.assign(document.createElement('span'), { textContent: linkDomain(primary.url) }), after ?? '');
    // Apply stage.
    const applyStage = document.querySelector<HTMLElement>('[data-stage="apply"]');
    if (applyStage) applyStage.hidden = !(APPLY_BEFORE.includes(rule.status) || (rule.status === 'visa_on_arrival' && rule.applyUrl));
    const by = applyBy(rule, arrival);
    const applyBySpan = $('apply-by');
    if (applyBySpan && by) {
      applyBySpan.replaceChildren('by ', Object.assign(document.createElement('strong'), { textContent: shortDay(by) }));
    }
    const airportVisa = $('airport-visa');
    if (airportVisa) airportVisa.hidden = !APPLY_BEFORE.includes(rule.status);
    // Arrival card opening date.
    const opensEl = $('card-opens');
    if (opensEl) {
      const opens = cardOpens(page.dest, arrival, entryPoint());
      if (opens) {
        opensEl.replaceChildren('You can file from ', Object.assign(document.createElement('strong'), { textContent: shortDay(opens) }), '.');
      } else opensEl.textContent = 'Add your arrival date above to see the day it opens.';
    }
    // The passport checker uses the same arrival date.
    const validityArrival = document.querySelector<HTMLInputElement>('.validity-checker input[name="arrival"]');
    if (validityArrival && arrival && !validityArrival.value) validityArrival.value = arrival;
  }

  dateInput.addEventListener('change', () => {
    arrival = valid(dateInput.value) ? dateInput.value : null;
    store.set(ARRIVE_KEY, arrival ?? '');
    render();
  });
  airportSelect?.addEventListener('change', () => {
    store.set(AIRPORTS, JSON.stringify({ ...airports(), [page.dest.id]: airportSelect.value }));
    render();
  });

  // Saved visas / residence cards changed the result (pair.ts).
  document.addEventListener('entryready:rule', (e) => {
    const r = (e as CustomEvent<JourneyRule | null>).detail;
    if (r) {
      rule = { status: r.status, maxStayDays: r.maxStayDays, sourceUrl: r.sourceUrl, applyUrl: r.applyUrl ?? null };
      render();
    }
  });

  // Add to my trip.
  const status = document.querySelector<HTMLElement>('[data-add-status]')!;
  document.querySelector('[data-add-trip]')?.addEventListener('click', () => {
    if (!arrival) {
      status.textContent = 'Add your arrival date first, then add the trip.';
      dateInput.focus();
      return;
    }
    const r = addStopToTrip(page.dest.id, arrival, entryPoint() ?? undefined);
    status.replaceChildren(
      r.full ? `Your trip already has ${MAX_TRIP_STOPS} stops. ` : r.added ? `Added to my trip (${r.count} stop${r.count === 1 ? '' : 's'}). ` : 'Already in my trip. ',
      Object.assign(document.createElement('a'), { href: '/my-trip/', textContent: 'View my trip →' }),
    );
    refreshTripBar();
  });

  render();
}
