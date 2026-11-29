/**
 * Browser code for the trip planner page.
 * - Stop editor: add (up to MAX_STOPS), remove, move up/down; keyboard focus follows each action
 * - Empty state with an example trip
 * - Rebuilds the combined date-ordered checklist on every change
 * - Copy as text, download a calendar (.ics) file
 * - Optional landing / departure times per stop → exact arrival-card opening time
 * - "Done" checkbox per arrival card (saved; stops its calendar reminders)
 * - "Remind me" per stop (saved; email reminders come later)
 * - "Clear trip" with an in-page confirm step
 * Everything is saved in localStorage (see trip-store.ts).
 */
import { fillAirportSelect, isAirportChoice } from './airport-select.ts';
import { landingClock, placeFor, zonesExplainer } from '../lib/arrival-window.ts';
import { buildChecklist, checklistToText, isCompleteStop, MAX_STOPS, type ChecklistTask, type TripStop } from '../lib/checklist.ts';
import { buildIcs } from '../lib/ics.ts';
import { addDays, parseDay, toDay, todayDay } from '../lib/dates.ts';
import { browserTimeZone } from '../lib/arrival-window.ts';
import { namesFrom, schengenFrom, type ClientData } from '../data/planner-data.ts';
import { initDocsController, type DocsController } from './docs-controller.ts';
import { getSavedPassport, savePassport } from './passport-store.ts';
import { emptyTrip, loadTrip, newStopId, saveTrip, type SavedTrip } from './trip-store.ts';
import { renderTimeline } from './trip-render.ts';

const data = JSON.parse(document.getElementById('planner-data')!.textContent!) as ClientData;
const passportsById = new Map(data.passports.map((p) => [p.id, p]));
const names = namesFrom(data.passports);
const schengen = schengenFrom(data.passports);
const $ = <T extends Element>(sel: string) => document.querySelector<T>(sel)!;

// Page elements
const passportSelect = $<HTMLSelectElement>('#planner [data-picker] select');
const expiryInput = $<HTMLInputElement>('#planner-expiry');
const stopList = $<HTMLOListElement>('[data-stop-list]');
const template = $<HTMLTemplateElement>('#stop-template');
const emptyBox = $<HTMLElement>('[data-empty]');
const addBtn = $<HTMLButtonElement>('[data-add]');
const clearBtn = $<HTMLButtonElement>('[data-clear]');
const confirmBox = $<HTMLElement>('[data-confirm]');
const announce = $<HTMLElement>('[data-announce]');
const stopCount = $<HTMLElement>('[data-stop-count]');
const results = $<HTMLElement>('[data-results]');
const shareBox = $<HTMLElement>('[data-share-box]');
const shareUrl = $<HTMLInputElement>('[data-share-url]');
const incomplete = $<HTMLElement>('[data-incomplete]');
const timeline = $<HTMLOListElement>('[data-timeline]');
const actionStatus = $<HTMLElement>('[data-action-status]');

let trip: SavedTrip = loadTrip();
/** The "Other visas or residence" section (set up at the end of this file). */
let docsUI: DocsController | null = null;
let tasks: ChecklistTask[] = [];

const currentPassport = () => passportsById.get(passportSelect.value) ?? data.passports[0]!;
const destName = (id: string) => data.destinations[id]?.name ?? 'this stop';

/* ---------- Stop editor ---------- */

/** Redraw the stop editors (only on add/remove/move/clear, so typing never loses focus). */
function renderEditors() {
  stopList.innerHTML = '';
  trip.stops.forEach((stop, i) => {
    const li = template.content.firstElementChild!.cloneNode(true) as HTMLLIElement;
    li.dataset.stopId = stop.id;
    const n = i + 1;
    const label = stop.destinationId ? `stop ${n}, ${destName(stop.destinationId)}` : `stop ${n}`;
    li.querySelector('[data-stop-title]')!.textContent = `Stop ${n}`;

    // Hints are linked to their inputs (aria-describedby) with ids unique to this stop.
    for (const hint of li.querySelectorAll<HTMLElement>('[data-hint-id]')) hint.id = `${stop.id}-hint-${hint.dataset.hintId}`;
    // Arrival airport: options for this stop's country; hidden when it has only one.
    const airportField = li.querySelector<HTMLElement>('[data-airport-field]')!;
    const airportSelect = li.querySelector<HTMLSelectElement>('[data-field="entryPointId"]')!;
    const airportLabel = li.querySelector<HTMLElement>('[data-airport-label]')!;
    const airportHint = li.querySelector<HTMLElement>('[data-airport-hint]')!;
    const landingHint = li.querySelector<HTMLElement>('[data-landing-hint]')!;
    // "Where in Indonesia are you landing?": only for countries with several time zones.
    const fillAirports = () => {
      const dest = data.destinations[stop.destinationId];
      const multiZone = dest ? new Set(dest.entryPoints.map((e) => e.timezone)).size > 1 : false;
      airportField.hidden = !multiZone;
      if (!dest || !multiZone) {
        stop.entryPointId = undefined;
        airportSelect.replaceChildren();
        landingHint.textContent = dest ? `${dest.name} time, where you land.` : 'Local time where you land.';
        return;
      }
      if (!isAirportChoice(dest, stop.entryPointId)) stop.entryPointId = dest.defaultEntryPoint;
      airportLabel.textContent = `Where in ${dest.name} are you landing?`;
      airportHint.textContent = zonesExplainer(dest);
      fillAirportSelect(airportSelect, dest, stop.entryPointId!);
      const clock = landingClock(placeFor(dest, stop.entryPointId));
      landingHint.textContent = clock === 'local time where you land' ? 'Local time where you land.' : `${clock}, where you land.`;
    };
    for (const field of ['destinationId', 'arrival', 'nights', 'arrivalTime', 'departureDate', 'departureTime', 'entryPointId'] as const) {
      const input = li.querySelector<HTMLInputElement | HTMLSelectElement>(`[data-field="${field}"]`)!;
      const id = `${stop.id}-${field}`;
      input.id = id;
      li.querySelector<HTMLLabelElement>(`[data-for="${field}"]`)!.htmlFor = id;
      if (input.dataset.hint) input.setAttribute('aria-describedby', `${stop.id}-hint-${input.dataset.hint}`);
      input.value = String(stop[field] ?? '');
      input.addEventListener('input', () => {
        if (field === 'nights') {
          const v = Number.parseInt(input.value, 10);
          stop.nights = Number.isFinite(v) && v >= 0 ? v : 0;
        } else {
          stop[field] = input.value;
        }
        if (field === 'destinationId' || field === 'entryPointId') fillAirports();
        update();
      });
    }

    fillAirports();
    const up = li.querySelector<HTMLButtonElement>('[data-move="-1"]')!;
    const down = li.querySelector<HTMLButtonElement>('[data-move="1"]')!;
    const remove = li.querySelector<HTMLButtonElement>('[data-remove]')!;
    up.disabled = i === 0;
    down.disabled = i === trip.stops.length - 1;
    up.setAttribute('aria-label', `Move ${label} up`);
    down.setAttribute('aria-label', `Move ${label} down`);
    remove.setAttribute('aria-label', `Remove ${label}`);
    up.addEventListener('click', () => move(stop.id, -1));
    down.addEventListener('click', () => move(stop.id, 1));
    remove.addEventListener('click', () => removeStop(stop.id));
    stopList.append(li);
  });

  const count = trip.stops.length;
  addBtn.disabled = count >= MAX_STOPS;
  addBtn.textContent = count >= MAX_STOPS ? `Maximum ${MAX_STOPS} stops` : '+ Add another stop';
  stopCount.textContent = count ? `${count} of ${MAX_STOPS} stops` : '';
  refreshEmpty();
}

/** Clear empty state: shown while no stop has a country yet. */
function refreshEmpty() {
  emptyBox.hidden = trip.stops.some((s) => s.destinationId);
}

/** A blank first stop, prefilled from the last country page viewed and the saved arrival date. */
function firstStop(): TripStop {
  const read = (k: string) => {
    try {
      return localStorage.getItem(k) ?? '';
    } catch {
      return '';
    }
  };
  const dest = read('entryready:destination');
  const arrive = read('entryready:arrive');
  return {
    id: newStopId(),
    destinationId: data.destinations[dest] ? dest : '',
    arrival: parseDay(arrive) && arrive >= toDay(todayDay()) ? arrive : '',
    nights: 4,
    remind: false,
  };
}

const focusIn = (stopId: string, selector: string) =>
  stopList.querySelector<HTMLElement>(`[data-stop-id="${stopId}"] ${selector}`)?.focus();

function addStop() {
  if (trip.stops.length >= MAX_STOPS) return;
  // Start the new stop when the previous one ends.
  const last = trip.stops[trip.stops.length - 1];
  const lastArrival = last && parseDay(last.arrival);
  const stop: TripStop = {
    id: newStopId(),
    destinationId: '',
    arrival: lastArrival ? toDay(addDays(lastArrival, last.nights)) : '',
    nights: 4,
    remind: false,
  };
  trip.stops.push(stop);
  renderEditors();
  update();
  focusIn(stop.id, '[data-field="destinationId"]');
  announce.textContent = `Stop ${trip.stops.length} added.`;
}

function removeStop(id: string) {
  const i = trip.stops.findIndex((s) => s.id === id);
  if (i < 0) return;
  const [gone] = trip.stops.splice(i, 1);
  renderEditors();
  update();
  const next = trip.stops[i] ?? trip.stops[i - 1];
  if (next) focusIn(next.id, '[data-field="destinationId"]');
  else addBtn.focus();
  announce.textContent = `${gone!.destinationId ? destName(gone!.destinationId) : 'Stop'} removed.`;
}

function move(id: string, by: -1 | 1) {
  const i = trip.stops.findIndex((s) => s.id === id);
  const j = i + by;
  if (i < 0 || j < 0 || j >= trip.stops.length) return;
  [trip.stops[i], trip.stops[j]] = [trip.stops[j]!, trip.stops[i]!];
  renderEditors();
  update();
  // Keep focus on the same button of the moved stop (or the other one if it's now disabled).
  const btn = stopList.querySelector<HTMLButtonElement>(`[data-stop-id="${id}"] [data-move="${by}"]`);
  (btn && !btn.disabled ? btn : stopList.querySelector<HTMLButtonElement>(`[data-stop-id="${id}"] [data-move="${-by}"]`))?.focus();
  announce.textContent = `Moved to stop ${j + 1}.`;
}

/** Example trip: Bangkok → Hanoi → Tokyo, starting about ten weeks from today (so nothing is overdue). */
function exampleTrip() {
  let day = addDays(todayDay(), 70);
  trip.stops = (
    [
      ['thailand', 4],
      ['vietnam', 4],
      ['japan', 5],
    ] as const
  )
    .filter(([id]) => data.destinations[id])
    .map(([destinationId, nights]) => {
      const stop: TripStop = { id: newStopId(), destinationId, arrival: toDay(day), nights, remind: false };
      day = addDays(day, nights);
      return stop;
    });
  renderEditors();
  update();
  focusIn(trip.stops[0]!.id, '[data-field="destinationId"]');
  announce.textContent = 'Example trip added: Bangkok, Hanoi, Tokyo. Change anything you like.';
}

/* ---------- Checklist ---------- */

function update() {
  trip.passportExpiry = expiryInput.value;
  saveTrip(trip);
  savePassport(passportSelect.value);

  const passport = currentPassport();
  tasks = buildChecklist({
    passport,
    documents: docsUI?.documents() ?? [],
    names,
    schengen,
    stops: trip.stops,
    destinations: data.destinations,
    passportExpiry: trip.passportExpiry || null,
    today: todayDay(),
    doneTasks: new Set(trip.doneTasks),
    homeTimeZone: browserTimeZone(),
  });

  const complete = trip.stops.filter((s) => isCompleteStop(s, data.destinations));
  results.hidden = complete.length === 0;
  incomplete.hidden = complete.length > 0;
  shareBox.hidden = true;
  refreshEmpty();
  actionStatus.textContent = '';
  if (!complete.length) return;

  renderTimeline(timeline, trip.stops, tasks, data.destinations, { onDone: setDone });
}

/** Tick / untick an arrival card. Redraws, then puts focus back on the same checkbox. */
function setDone(taskId: string, done: boolean, focusId: string) {
  const set = new Set(trip.doneTasks);
  if (done) set.add(taskId);
  else set.delete(taskId);
  // Forget ticks for stops that no longer exist.
  const ids = new Set(trip.stops.map((s) => s.id));
  trip.doneTasks = [...set].filter((id) => ids.has(id.split(':')[0]!));
  update();
  document.getElementById(focusId)?.focus();
  actionStatus.textContent = done ? 'Marked as done. Its calendar reminders are left out.' : 'Marked as not done.';
}

/* ---------- Copy and calendar ---------- */

$<HTMLButtonElement>('[data-copy]').addEventListener('click', async () => {
  const text = checklistToText(tasks, trip.stops, data.destinations, currentPassport().name);
  try {
    await navigator.clipboard.writeText(text);
    actionStatus.textContent = 'Copied. Paste it into your notes or an email.';
  } catch {
    // Older browsers / blocked clipboard: fall back to a hidden textarea.
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'absolute';
    area.style.left = '-9999px';
    document.body.append(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    actionStatus.textContent = ok ? 'Copied.' : 'Could not copy. Please select the text manually.';
  }
});

$<HTMLButtonElement>('[data-ics]').addEventListener('click', () => {
  const place = new Map(trip.stops.map((s) => [s.id, destName(s.destinationId)]));
  const ics = buildIcs(tasks, (t) => place.get(t.stopId) ?? '');
  const url = URL.createObjectURL(new Blob([ics], { type: 'text/calendar;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = 'entryready-trip.ics';
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  const events = (ics.match(/BEGIN:VEVENT/g) ?? []).length;
  actionStatus.textContent = `Calendar file downloaded (${events} events). Open it to add them to your calendar.`;
});

/* ---------- Clear trip (in-page confirm, no browser alert) ---------- */

clearBtn.addEventListener('click', () => {
  confirmBox.hidden = false;
  $<HTMLButtonElement>('[data-confirm-yes]').focus();
});
$<HTMLButtonElement>('[data-confirm-no]').addEventListener('click', () => {
  confirmBox.hidden = true;
  clearBtn.focus();
});
$<HTMLButtonElement>('[data-confirm-yes]').addEventListener('click', () => {
  trip = emptyTrip();
  trip.stops.push({ ...firstStop(), destinationId: '', arrival: '' });
  expiryInput.value = '';
  confirmBox.hidden = true;
  renderEditors();
  update();
  focusIn(trip.stops[0]!.id, '[data-field="destinationId"]');
  announce.textContent = 'Trip cleared.';
});
confirmBox.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') $<HTMLButtonElement>('[data-confirm-no]').click();
});

/* ---------- Steps (progress indicator) ---------- */

const stepLinks = [...document.querySelectorAll<HTMLAnchorElement>('[data-step-link]')];
function showStep(n: number, { focus = true } = {}) {
  document.querySelectorAll<HTMLElement>('[data-step]').forEach((el) => (el.hidden = el.dataset.step !== String(n)));
  stepLinks.forEach((a) => {
    if (a.dataset.stepLink === String(n)) a.setAttribute('aria-current', 'step');
    else a.removeAttribute('aria-current');
  });
  if (focus) document.getElementById(`step-${n}-heading`)?.focus();
}
stepLinks.forEach((a) =>
  a.addEventListener('click', (e) => {
    e.preventDefault();
    showStep(Number(a.dataset.stepLink));
  }),
);
document.querySelectorAll<HTMLButtonElement>('[data-go]').forEach((b) => b.addEventListener('click', () => showStep(Number(b.dataset.go))));

/* ---------- Share link: the trip in the URL hash (#trip=…), never sent to a server ---------- */

type SharedStop = [string, string, number, string?];
const toBase64Url = (s: string) => btoa(unescape(encodeURIComponent(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromBase64Url = (s: string) => decodeURIComponent(escape(atob(s.replace(/-/g, '+').replace(/_/g, '/'))));

$<HTMLButtonElement>('[data-share]').addEventListener('click', async () => {
  const stops: SharedStop[] = trip.stops
    .filter((s) => isCompleteStop(s, data.destinations))
    .map((s) => (s.entryPointId ? [s.destinationId, s.arrival, s.nights, s.entryPointId] : [s.destinationId, s.arrival, s.nights]));
  // Only the stops and the passport type: no expiry date, no other visas.
  const url = `${location.origin}/my-trip/#trip=${toBase64Url(JSON.stringify({ p: currentPassport().id, s: stops }))}`;
  shareUrl.value = url;
  shareBox.hidden = false;
  try {
    await navigator.clipboard.writeText(url);
    actionStatus.textContent = 'Link copied. Anyone with it can open this trip.';
  } catch {
    shareUrl.select();
    actionStatus.textContent = 'Copy the link below.';
  }
});

/** A trip from a shared link, or null. */
function sharedTrip(): { p: string; s: SharedStop[] } | null {
  const m = location.hash.match(/^#trip=([A-Za-z0-9_-]+)$/);
  if (!m) return null;
  try {
    const t = JSON.parse(fromBase64Url(m[1]!));
    if (!t || !Array.isArray(t.s)) return null;
    const stops = (t.s as unknown[])
      .filter((x): x is SharedStop => Array.isArray(x) && typeof x[0] === 'string' && data.destinations[x[0]] !== undefined && Boolean(parseDay(String(x[1]))))
      .slice(0, MAX_STOPS);
    return stops.length ? { p: passportsById.has(t.p) ? t.p : '', s: stops } : null;
  } catch {
    return null;
  }
}

function openShared(shared: { p: string; s: SharedStop[] }) {
  trip.stops = shared.s.map(([destinationId, arrival, nights, entryPointId]) => ({
    id: newStopId(),
    destinationId,
    arrival,
    nights: Math.max(0, Math.round(Number(nights) || 0)),
    remind: false,
    ...(entryPointId ? { entryPointId } : {}),
  }));
  trip.doneTasks = [];
  if (shared.p) {
    passportSelect.value = shared.p;
    passportSelect.dispatchEvent(new Event('change'));
  }
  renderEditors();
  update();
  history.replaceState(null, '', location.pathname);
  showStep(3);
  announce.textContent = 'Shared trip opened.';
}

/* ---------- Start ---------- */

addBtn.addEventListener('click', addStop);
document.querySelectorAll<HTMLButtonElement>('[data-example]').forEach((b) => b.addEventListener('click', exampleTrip));
passportSelect.addEventListener('change', () => {
  docsUI?.setPassport(currentPassport());
  update();
});
expiryInput.addEventListener('input', update);

// Restore the saved fields BEFORE the passport: restoring the passport fires "change",
// which saves the trip, and must not save empty expiry/extra fields over the saved ones.
expiryInput.value = trip.passportExpiry;
const savedPassport = getSavedPassport();
if (savedPassport && passportsById.has(savedPassport)) {
  passportSelect.value = savedPassport;
  passportSelect.dispatchEvent(new Event('change')); // the combobox shows the saved name
}
// Other visas or residence (saved in this browser only); any change rebuilds the checklist.
docsUI = initDocsController({ data, passport: currentPassport(), onChange: () => update() });
// Always at least one stop row (the HTML already shows one; this one may be prefilled).
if (!trip.stops.length) trip.stops.push(firstStop());
renderEditors();
update();
showStep(1, { focus: false });

const shared = sharedTrip();
if (shared) {
  const mine = trip.stops.some((s) => s.destinationId);
  if (!mine) openShared(shared);
  else {
    const box = $<HTMLElement>('[data-share-confirm]');
    box.hidden = false;
    $<HTMLButtonElement>('[data-share-yes]').addEventListener('click', () => {
      box.hidden = true;
      openShared(shared);
    });
    $<HTMLButtonElement>('[data-share-no]').addEventListener('click', () => {
      box.hidden = true;
      history.replaceState(null, '', location.pathname);
    });
  }
}
