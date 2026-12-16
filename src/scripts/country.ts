/**
 * Country page (src/pages/[slug]/[destination].astro): the dated parts of the journey.
 * - Arrival date from ?arrive=YYYY-MM-DD, else the saved one (localStorage "entryready:arrive"),
 *   else asked inline ("When do you arrive?"). Changing it updates every date on the page.
 * - "Your things to do", the apply-by date, the arrival card's real opening date, the primary link
 * - Airport choice for countries with several (remembered in "entryready:airports")
 * - "Add to my trip"
 * - When saved visas / residence cards change the result (pair.ts), the verdict follows.
 * - "Your details · Edit" (YourDetails.astro): fix the passport, country or date on this page.
 * - "Where do you live?" (Japan's eVISA, visaPolicy.residenceRoutes): when a visa is needed, the
 *   route depends on the country of residence (default: the passport country; remembered in
 *   "entryready:residence"). Fills the answer card and the ResidenceRoute.astro box.
 */
import { isAirportChoice } from './airport-select.ts';
import { answerSteps, applyBy, cardOpens, shortDay, primaryLink, ARRIVE_KEY, APPLY_BEFORE, type JourneyDest, type JourneyRule, type Step } from '../lib/journey.ts';
import { verdict } from '../lib/status.ts';
import { parseDay } from '../lib/dates.ts';
import { linkDomain } from '../lib/links.ts';
import { chipHtml } from './rule-view.ts';
import { addStopToTrip } from './trip-store.ts';
import { refreshTripBar } from './trip-bar.ts';
import { MAX_TRIP_STOPS } from '../config.ts';
import { clientPairPath } from '../data/planner-data.ts';
import { savePassport } from './passport-store.ts';
import { asksResidence, pickRoute, RESIDENCE_KEY } from '../lib/residence.ts';
import { LEAD_DAYS } from '../lib/checklist.ts';
import { leadText } from '../lib/journey.ts';
import { STATUS_INFO } from '../lib/status.ts';
import type { ResidenceRoutes } from '../data/schema.ts';

interface PageData {
  passportId: string;
  passportSlug: string;
  rule: JourneyRule & { conditions?: string[] };
  dest: JourneyDest;
  routes: ResidenceRoutes | null;
}
const el = document.getElementById('country-data');
if (el) {
  const page = JSON.parse(el.textContent!) as PageData;
  /** The passport's result (after saved visas / residence cards), before "Where do you live?". */
  let baseRule: JourneyRule & { conditions?: string[] } = page.rule;
  /** What the page shows: the base result, or the route for where the traveller lives. */
  let rule: JourneyRule & { verdictText?: string | null } = page.rule;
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
  if (airportSelect && savedAirport && isAirportChoice(page.dest, savedAirport)) airportSelect.value = savedAirport;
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

  // "Your details" line: shows the arrival date (or that there is none yet).
  const ydDate = document.querySelector<HTMLElement>('[data-yd-date]');
  const showDetails = () => {
    if (!ydDate) return;
    const d = parseDay(arrival ?? '');
    if (d) ydDate.textContent = shortDay(d);
    else {
      // No date yet: a link that opens the editor at the date box.
      const add = Object.assign(document.createElement('button'), { type: 'button', className: 'link-btn yd-add-date', textContent: 'Add a date' });
      add.addEventListener('click', () => openDetails?.(true));
      ydDate.replaceChildren(add);
    }
  };
  /** Set once the editor is ready (below): opens it, optionally at the date box. */
  let openDetails: ((focusDate?: boolean) => void) | null = null;

  // "Where do you live?"
  const residenceSelect = $<HTMLSelectElement>('residence');
  const routeBox = document.querySelector<HTMLElement>('[data-residence-route]');
  const savedResidence = store.get(RESIDENCE_KEY);
  if (residenceSelect && savedResidence && [...residenceSelect.options].some((o) => o.value === savedResidence)) residenceSelect.value = savedResidence;
  const r$ = (name: string) => routeBox?.querySelector<HTMLElement>(`[data-r="${name}"]`) ?? null;
  const fillList = (ul: HTMLElement, items: readonly string[]) =>
    ul.replaceChildren(...items.map((c) => Object.assign(document.createElement('li'), { textContent: c })));

  /** Work out what to show from the base result and where the traveller lives. */
  function applyResidence() {
    const ask = asksResidence(page.routes ?? undefined, baseRule.status);
    const askBox = $('residence-ask');
    if (askBox) askBox.hidden = !ask;
    if (routeBox) routeBox.hidden = !ask;
    if (!ask || !residenceSelect) {
      rule = { ...baseRule, verdictText: null };
      return;
    }
    const route = pickRoute(page.routes!, page.passportId, residenceSelect.value);
    rule = { ...baseRule, status: route.status, verdictText: route.verdict, sourceUrl: route.sourceUrl };
    const place = residenceSelect.selectedOptions[0]?.textContent ?? '';
    r$('where')!.textContent = `For people living in ${place} (change it in the answer above).`;
    r$('verdict')!.textContent = route.verdict;
    r$('action')!.textContent = route.actionText;
    r$('conditions-wrap')!.hidden = route.conditions.length === 0;
    fillList(r$('conditions')!, route.conditions);
    r$('warning-wrap')!.hidden = !route.warning;
    r$('warning')!.textContent = route.warning ?? '';
    const applyAction = $('apply-action');
    if (applyAction) applyAction.textContent = route.actionText;
  }
  residenceSelect?.addEventListener('change', () => {
    store.set(RESIDENCE_KEY, residenceSelect.value);
    applyResidence();
    render();
  });

  function render() {
    showDetails();
    // Conditions from the rule's source (e.g. "ePassport required").
    const conditions = baseRule.conditions ?? [];
    const condBox = $('conditions');
    if (condBox) {
      condBox.hidden = conditions.length === 0;
      fillList($('conditions-list')!, conditions);
    }
    // Apply stage wording follows the status (eVisa: 2 weeks, embassy visa: 4 weeks).
    if (APPLY_BEFORE.includes(rule.status)) {
      const lead = LEAD_DAYS[rule.status as keyof typeof LEAD_DAYS];
      const title = $('apply-title');
      if (title) title.textContent = lead >= 7 ? `${leadText(lead)} before` : 'A few days before';
      const what = $('apply-what');
      if (what) what.textContent = `Apply for your ${STATUS_INFO[rule.status].applyNoun}`;
      const noun = $('airport-noun');
      if (noun) noun.textContent = STATUS_INFO[rule.status].applyNoun;
      const applyBySpan = $('apply-by');
      if (applyBySpan && !arrival) applyBySpan.replaceChildren('at least ', Object.assign(document.createElement('strong'), { textContent: leadText(lead) }), ' before you travel');
    }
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

  // Keep ?arrive= in the address in step with the date, so a reload or a shared link shows the same day.
  const syncUrl = () => {
    const u = new URL(location.href);
    if (arrival) u.searchParams.set('arrive', arrival);
    else u.searchParams.delete('arrive');
    history.replaceState(null, '', u);
  };

  dateInput.addEventListener('change', () => {
    arrival = valid(dateInput.value) ? dateInput.value : null;
    store.set(ARRIVE_KEY, arrival ?? '');
    syncUrl();
    render();
  });
  airportSelect?.addEventListener('change', () => {
    store.set(AIRPORTS, JSON.stringify({ ...airports(), [page.dest.id]: airportSelect.value }));
    render();
  });

  // "Your details · Edit": change passport, country or date right here.
  const ydForm = document.querySelector<HTMLFormElement>('[data-yd-form]');
  const ydEdit = document.querySelector<HTMLButtonElement>('[data-yd-edit]');
  if (ydForm && ydEdit) {
    const ydPassport = ydForm.querySelector<HTMLSelectElement>('[data-picker] select')!;
    const ydDest = ydForm.querySelector<HTMLSelectElement>('#yd-dest')!;
    const ydDateInput = ydForm.querySelector<HTMLInputElement>('#yd-date')!;
    const slugs = JSON.parse(ydForm.querySelector('[data-yd-slugs]')!.textContent!) as Record<string, string>;
    const editLabel = ydEdit.querySelector<HTMLElement>('[data-yd-edit-label]')!;
    const setOpen = (open: boolean, focusDate = false) => {
      ydForm.hidden = !open;
      ydEdit.setAttribute('aria-expanded', String(open));
      editLabel.textContent = open ? 'Close' : 'Edit';
      if (open) {
        // Start from what the page shows now.
        ydPassport.value = page.passportId;
        ydPassport.dispatchEvent(new Event('change')); // the combobox shows the name
        ydDest.value = page.dest.id;
        ydDateInput.value = arrival ?? '';
        if (focusDate) ydDateInput.focus();
        else ydForm.querySelector<HTMLInputElement>('[data-picker] input, select')?.focus();
      }
    };
    openDetails = (focusDate) => setOpen(true, focusDate);
    ydEdit.addEventListener('click', () => setOpen(ydEdit.getAttribute('aria-expanded') !== 'true'));
    ydForm.querySelector('[data-yd-cancel]')!.addEventListener('click', () => {
      setOpen(false);
      ydEdit.focus();
    });
    // The phone context bar's "Change" link opens the form.
    document.querySelectorAll<HTMLAnchorElement>('a[href="#your-details"]').forEach((a) =>
      a.addEventListener('click', (e) => {
        e.preventDefault();
        document.getElementById('your-details')!.scrollIntoView({ behavior: 'smooth', block: 'start' });
        setOpen(true);
      }),
    );
    ydForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const newDate = valid(ydDateInput.value) ? ydDateInput.value : '';
      store.set(ARRIVE_KEY, newDate);
      const passportId = slugs[ydPassport.value] ? ydPassport.value : page.passportId;
      if (passportId === page.passportId && ydDest.value === page.dest.id) {
        // Same page: just update the date.
        arrival = newDate || null;
        dateInput.value = newDate;
        syncUrl();
        render();
        setOpen(false);
        ydEdit.focus();
        return;
      }
      savePassport(passportId);
      store.set('entryready:destination', ydDest.value);
      location.href = clientPairPath(slugs[passportId]!, ydDest.value) + (newDate ? `?arrive=${newDate}` : '');
    });
  }

  // Saved visas / residence cards changed the result (pair.ts).
  document.addEventListener('entryready:rule', (e) => {
    const r = (e as CustomEvent<JourneyRule | null>).detail;
    if (r) {
      baseRule = { status: r.status, maxStayDays: r.maxStayDays, sourceUrl: r.sourceUrl, applyUrl: r.applyUrl ?? null, conditions: (r as { conditions?: string[] }).conditions ?? [] };
    } else {
      // Returning resident: no visa route to choose.
      const askBox = $('residence-ask');
      if (askBox) askBox.hidden = true;
      if (routeBox) routeBox.hidden = true;
      return;
    }
    applyResidence();
    render();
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

  applyResidence();
  render();
}
