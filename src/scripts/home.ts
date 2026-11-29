/**
 * Browser code for the home page.
 * - The sentence form: passport + destination + optional arrival date →
 *   /<passport>-passport/<country>/?arrive=YYYY-MM-DD (passport, country and date are remembered)
 * - The compact grid: every destination re-resolved for the chosen passport (and the traveller's
 *   saved visas / residence cards), with "With your …" badges
 * - "Other visas and residence" line under the form (docs-controller.ts)
 */
import { getResult } from '../lib/documents.ts';
import { todayIsoLocal } from '../lib/documents.ts';
import { ARRIVE_KEY } from '../lib/journey.ts';
import type { ClientData } from '../data/planner-data.ts';
import { clientPairPath, namesFrom, schengenFrom } from '../data/planner-data.ts';
import { initDocsController } from './docs-controller.ts';
import { getSavedPassport, savePassport } from './passport-store.ts';
import { fillTile } from './rule-view.ts';

const DEST_KEY = 'entryready:destination';
const store = {
  get(key: string): string | null {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set(key: string, value: string) {
    try {
      if (value) localStorage.setItem(key, value);
      else localStorage.removeItem(key);
    } catch {
      /* storage unavailable */
    }
  },
};

const data = JSON.parse(document.getElementById('planner-data')!.textContent!) as ClientData;
const passportsById = new Map(data.passports.map((p) => [p.id, p]));
const names = namesFrom(data.passports);
const schengen = schengenFrom(data.passports);

const form = document.querySelector<HTMLFormElement>('[data-journey-form]')!;
const picker = form.querySelector<HTMLSelectElement>('[data-picker] select')!;
const destSelect = form.querySelector<HTMLSelectElement>('#dest-select')!;
const dateInput = form.querySelector<HTMLInputElement>('#arrive-date')!;
const error = form.querySelector<HTMLElement>('[data-journey-error]')!;
const currentPassport = () => passportsById.get(picker.value) ?? data.passports[0]!;

/** Refill the grid for the chosen passport and saved documents. */
function refreshGrid() {
  const passport = currentPassport();
  const documents = docs.documents();
  document.querySelector('[data-grid-passport]')!.textContent = passport.name;
  for (const dest of Object.values(data.destinations)) {
    const ev = getResult(passport, dest, documents, null, { today: todayIsoLocal(), names, schengen });
    const tile = document.querySelector<HTMLAnchorElement>(`a[data-tile="${CSS.escape(dest.id)}"]`);
    if (!tile) continue;
    fillTile(tile, ev);
    tile.href = clientPairPath(passport.slug, dest.id);
  }
}

// Restore: a passport in the address (?passport=in) wins over the saved one.
const params = new URL(location.href).searchParams;
const fromUrl = params.get('passport');
const saved = fromUrl && passportsById.has(fromUrl) ? fromUrl : getSavedPassport();
if (saved && passportsById.has(saved)) {
  picker.value = saved;
  picker.dispatchEvent(new Event('change')); // lets the combobox show the saved name
}
const savedDest = store.get(DEST_KEY);
if (savedDest && data.destinations[savedDest]) destSelect.value = savedDest;
const savedDate = store.get(ARRIVE_KEY);
if (savedDate && savedDate >= todayIsoLocal()) dateInput.value = savedDate;

const docs = initDocsController({ data, passport: currentPassport(), onChange: refreshGrid });
picker.addEventListener('change', () => {
  savePassport(picker.value);
  docs.setPassport(currentPassport());
  refreshGrid();
});
destSelect.addEventListener('change', () => {
  error.hidden = true;
  destSelect.removeAttribute('aria-invalid');
});

form.addEventListener('submit', (e) => {
  e.preventDefault();
  if (!destSelect.value) {
    error.hidden = false;
    destSelect.setAttribute('aria-invalid', 'true');
    destSelect.focus();
    return;
  }
  const passport = currentPassport();
  savePassport(passport.id);
  store.set(DEST_KEY, destSelect.value);
  store.set(ARRIVE_KEY, dateInput.value);
  const url = clientPairPath(passport.slug, destSelect.value) + (dateInput.value ? `?arrive=${dateInput.value}` : '');
  location.href = url;
});

// "Check one country" card: jump to the form and put focus in it.
document.querySelector('[data-focus-form]')?.addEventListener('click', (e) => {
  e.preventDefault();
  document.getElementById('check')!.scrollIntoView({ behavior: 'smooth', block: 'start' });
  form.querySelector<HTMLElement>('input, select')?.focus({ preventScroll: true });
});

refreshGrid();
if (params.get('documents') === 'open') docs.openAdd();
