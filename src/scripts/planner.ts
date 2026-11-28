/**
 * Browser code for the trip planner page.
 * - Stop editor: add (up to 6), remove, move up/down; keyboard focus follows each action
 * - Empty state with an example trip
 * - Rebuilds the stop cards and the date-ordered list on every change
 * - Copy as text, download a calendar (.ics) file
 * - Optional landing / departure times per stop → exact arrival-card opening time
 * - "Done" checkbox per arrival card (saved; stops its calendar reminders)
 * - "Remind me" per stop (saved; email reminders come later)
 * - "Clear trip" with an in-page confirm step
 * Everything is saved in localStorage (see trip-store.ts).
 */
import { buildChecklist, checklistToText, isCompleteStop, MAX_STOPS, type ChecklistTask, type TripStop } from '../lib/checklist.ts';
import { buildIcs } from '../lib/ics.ts';
import { addDays, parseDay, toDay, todayDay } from '../lib/dates.ts';
import { browserTimeZone } from '../lib/arrival-window.ts';
import { clientPairPath, namesFrom, schengenFrom, type ClientData } from '../data/planner-data.ts';
import { initDocsController, type DocsController } from './docs-controller.ts';
import { getSavedPassport, savePassport } from './passport-store.ts';
import { emptyTrip, loadTrip, newStopId, saveTrip, type SavedTrip } from './trip-store.ts';
import { renderStopCards, renderTimeline } from './trip-render.ts';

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
const stopActions = $<HTMLElement>('[data-stop-actions]');
const addBtn = $<HTMLButtonElement>('[data-add]');
const clearBtn = $<HTMLButtonElement>('[data-clear]');
const confirmBox = $<HTMLElement>('[data-confirm]');
const announce = $<HTMLElement>('[data-announce]');
const stopCount = $<HTMLElement>('[data-stop-count]');
const results = $<HTMLElement>('[data-results]');
const incomplete = $<HTMLElement>('[data-incomplete]');
const cards = $<HTMLUListElement>('[data-stop-cards]');
const timeline = $<HTMLOListElement>('[data-timeline]');
const actionStatus = $<HTMLElement>('[data-action-status]');

let trip: SavedTrip = loadTrip();
/** The "Other visas or residence" section (set up at the end of this file). */
let docsUI: DocsController | null = null;
let tasks: ChecklistTask[] = [];

const currentPassport = () => passportsById.get(passportSelect.value) ?? data.passports[0]!;
const destName = (id: string) => data.destinations[id]?.mainCity ?? 'this stop';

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
    const fillAirports = () => {
      const dest = data.destinations[stop.destinationId];
      const eps = dest?.entryPoints ?? [];
      airportField.hidden = eps.length < 2;
      if (!dest || eps.length < 2) {
        stop.entryPointId = undefined;
        airportSelect.replaceChildren();
        return;
      }
      if (!eps.some((e) => e.id === stop.entryPointId)) stop.entryPointId = dest.defaultEntryPoint;
      airportSelect.replaceChildren(
        ...eps.map((e) => {
          const o = document.createElement('option');
          o.value = e.id;
          o.textContent = `${e.city} (${e.iata})`;
          o.selected = e.id === stop.entryPointId;
          return o;
        }),
      );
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
        if (field === 'destinationId') fillAirports();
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
  emptyBox.hidden = count > 0;
  stopActions.hidden = count === 0;
  addBtn.disabled = count >= MAX_STOPS;
  addBtn.textContent = count >= MAX_STOPS ? `Maximum ${MAX_STOPS} stops` : '+ Add a stop';
  stopCount.textContent = count ? `${count} of ${MAX_STOPS} stops` : '';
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
  else $<HTMLElement>('[data-add-first]').focus();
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
  incomplete.hidden = complete.length > 0 || trip.stops.length === 0;
  actionStatus.textContent = '';
  if (!complete.length) return;

  renderStopCards(cards, trip.stops, tasks, data.destinations, {
    pageHref: (destId) => clientPairPath(passport.slug, destId),
    onRemind: (stopId, on) => {
      const stop = trip.stops.find((s) => s.id === stopId);
      if (stop) stop.remind = on;
      saveTrip(trip);
    },
    onDone: setDone,
  });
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
  expiryInput.value = '';
  confirmBox.hidden = true;
  renderEditors();
  update();
  $<HTMLElement>('[data-add-first]').focus();
  announce.textContent = 'Trip cleared.';
});
confirmBox.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') $<HTMLButtonElement>('[data-confirm-no]').click();
});

/* ---------- Start ---------- */

addBtn.addEventListener('click', addStop);
$<HTMLButtonElement>('[data-add-first]').addEventListener('click', addStop);
$<HTMLButtonElement>('[data-example]').addEventListener('click', exampleTrip);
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
renderEditors();
update();
