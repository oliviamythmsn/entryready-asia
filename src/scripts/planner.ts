/**
 * Browser code for the trip planner page.
 * - Builds the stop rows (2–4)
 * - Saves the trip in localStorage whenever something changes
 * - Rebuilds the checklist (logic lives in src/lib/checklist.ts)
 * - "Copy checklist" copies a plain-text version
 */
import {
  buildChecklist,
  checklistToText,
  type ChecklistTask,
  type TripStop,
} from '../lib/checklist.ts';
import { formatDay, parseDay, todayDay } from '../lib/dates.ts';
import { getSavedPassport, savePassport } from './passport-store.ts';
import { clientPairPath, type ClientData } from '../data/planner-data.ts';

const MIN_STOPS = 2;
const MAX_STOPS = 4;
const TRIP_KEY = 'entryready:trip';

interface SavedTrip {
  expiry: string;
  stops: TripStop[];
}

const data = JSON.parse(document.getElementById('planner-data')!.textContent!) as ClientData;
const passportsById = new Map(data.passports.map((p) => [p.id, p]));

// Page elements
// The passport <select> (upgraded to a searchable combobox by PassportPicker).
const passportSelect = document.querySelector<HTMLSelectElement>('#planner [data-picker] select')!;
const currentPassport = () => passportsById.get(passportSelect.value) ?? data.passports[0]!;
const expiryInput = document.getElementById('planner-expiry') as HTMLInputElement;
const stopsList = document.getElementById('stops') as HTMLOListElement;
const template = document.getElementById('stop-template') as HTMLTemplateElement;
const addBtn = document.getElementById('add-stop') as HTMLButtonElement;
const clearBtn = document.getElementById('clear-trip') as HTMLButtonElement;
const tasksList = document.getElementById('tasks') as HTMLUListElement;
const statusEl = document.getElementById('checklist-status') as HTMLElement;
const copyBtn = document.getElementById('copy-checklist') as HTMLButtonElement;
const copyStatus = document.getElementById('copy-status') as HTMLElement;

let currentTasks: ChecklistTask[] = [];

/* ---------- Saving & loading ---------- */

function emptyStop(): TripStop {
  return { destinationId: '', arrival: '', nights: 7 };
}

function loadTrip(): SavedTrip {
  try {
    const raw = localStorage.getItem(TRIP_KEY);
    if (raw) {
      const trip = JSON.parse(raw) as SavedTrip;
      if (Array.isArray(trip.stops) && trip.stops.length >= MIN_STOPS) {
        return { expiry: trip.expiry ?? '', stops: trip.stops.slice(0, MAX_STOPS) };
      }
    }
  } catch {
    /* storage blocked or damaged: start fresh */
  }
  return { expiry: '', stops: [emptyStop(), emptyStop()] };
}

function saveTrip(trip: SavedTrip) {
  try {
    localStorage.setItem(TRIP_KEY, JSON.stringify(trip));
  } catch {
    /* storage unavailable */
  }
}

/** Read the current form values. */
function readTrip(): SavedTrip {
  const stops = [...stopsList.querySelectorAll<HTMLLIElement>('li.stop')].map((li) => {
    const get = (f: string) => li.querySelector<HTMLInputElement | HTMLSelectElement>(`[data-field="${f}"]`)!.value;
    const nights = Number.parseInt(get('nights'), 10);
    return {
      destinationId: get('destinationId'),
      arrival: get('arrival'),
      nights: Number.isFinite(nights) && nights >= 0 ? nights : 0,
    };
  });
  return { expiry: expiryInput.value, stops };
}

/* ---------- Stop rows ---------- */

function renderStops(stops: TripStop[]) {
  stopsList.innerHTML = '';
  stops.forEach((stop, i) => {
    const li = template.content.firstElementChild!.cloneNode(true) as HTMLLIElement;
    const n = i + 1;
    li.querySelector('[data-stop-title]')!.textContent = `Stop ${n}`;
    li.querySelector('[data-remove-label]')!.textContent = ` stop ${n}`;

    // Give every field a unique id so its <label> is connected (accessibility).
    for (const field of ['destinationId', 'arrival', 'nights'] as const) {
      const input = li.querySelector<HTMLInputElement | HTMLSelectElement>(`[data-field="${field}"]`)!;
      const labelKey = field === 'destinationId' ? 'country' : field;
      const id = `stop-${n}-${field}`;
      input.id = id;
      li.querySelector<HTMLLabelElement>(`[data-for="${labelKey}"]`)!.htmlFor = id;
      input.value = String(stop[field] ?? '');
    }

    const removeBtn = li.querySelector<HTMLButtonElement>('[data-remove]')!;
    removeBtn.hidden = stops.length <= MIN_STOPS;
    removeBtn.addEventListener('click', () => {
      const trip = readTrip();
      trip.stops.splice(i, 1);
      renderStops(trip.stops);
      update();
    });
    stopsList.append(li);
  });
  addBtn.hidden = stops.length >= MAX_STOPS;
}

/* ---------- Checklist ---------- */

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text; // textContent: never injects HTML
  return node;
}

function renderTasks(tasks: ChecklistTask[]) {
  tasksList.innerHTML = '';
  for (const t of tasks) {
    const li = el('li', `task task--${t.kind}`);
    li.append(el('div', 'task-date', formatDay(parseDay(t.date)!)));

    const body = el('div');
    const flags = el('div', 'task-flags');
    if (t.overdue) flags.append(el('span', 'tag tag--overdue', 'Overdue'));
    if (t.kind === 'warning') flags.append(el('span', 'tag tag--warning', 'Warning'));
    if (!t.verified) {
      const badge = el('span', 'badge badge--unverified', '⚠ Not yet verified, check the official source');
      flags.append(badge);
    }
    if (flags.childElementCount) body.append(flags);

    body.append(el('p', 'task-title', t.title));
    body.append(el('p', 'small', t.detail));

    const links = el('p', 'small');
    if (t.url) {
      const a = el('a', 'official-link', 'Official link');
      a.href = t.url;
      a.target = '_blank';
      a.rel = 'noopener';
      links.append(a);
    }
    const pagePath = data.destinations[t.destinationId] ? clientPairPath(currentPassport().slug, t.destinationId) : null;
    if (pagePath) {
      if (t.url) links.append(' · ');
      const a = el('a', '', 'Country page');
      a.href = pagePath;
      links.append(a);
    }
    if (links.childNodes.length) body.append(links);

    li.append(body);
    tasksList.append(li);
  }
}

function update() {
  const trip = readTrip();
  saveTrip(trip);
  savePassport(passportSelect.value);

  currentTasks = buildChecklist({
    passport: currentPassport(),
    stops: trip.stops,
    destinations: data.destinations,
    passportExpiry: trip.expiry || null,
    today: todayDay(),
  });

  renderTasks(currentTasks);
  const complete = trip.stops.filter((s) => s.destinationId && parseDay(s.arrival)).length;
  statusEl.textContent =
    complete === 0
      ? 'Add a country and an arrival date to see your checklist.'
      : `${currentTasks.length} item(s) for ${complete} stop(s).`;
  copyBtn.disabled = currentTasks.length === 0;
  copyStatus.textContent = '';
}

/* ---------- Copy ---------- */

copyBtn.addEventListener('click', async () => {
  const passportName = currentPassport().name;
  const text = checklistToText(currentTasks, passportName);
  try {
    await navigator.clipboard.writeText(text);
    copyStatus.textContent = 'Copied. Paste it into your notes or an email.';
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
    copyStatus.textContent = ok ? 'Copied.' : 'Could not copy. Please select the text manually.';
  }
});

/* ---------- Start ---------- */

const saved = loadTrip();
const savedPassport = getSavedPassport();
if (savedPassport && passportsById.has(savedPassport)) {
  passportSelect.value = savedPassport;
  passportSelect.dispatchEvent(new Event('change')); // the combobox shows the saved name
}
expiryInput.value = saved.expiry;
renderStops(saved.stops);
update();

// Any change in the form rebuilds the checklist.
document.getElementById('planner')!.addEventListener('input', update);
document.getElementById('planner')!.addEventListener('change', update);

addBtn.addEventListener('click', () => {
  const trip = readTrip();
  if (trip.stops.length >= MAX_STOPS) return;
  trip.stops.push(emptyStop());
  renderStops(trip.stops);
  update();
  // Move keyboard focus to the new stop's country field.
  stopsList.querySelector<HTMLSelectElement>('li.stop:last-child select')?.focus();
});

clearBtn.addEventListener('click', () => {
  if (!confirm('Clear your trip and start over?')) return;
  expiryInput.value = '';
  renderStops([emptyStop(), emptyStop()]);
  update();
});
