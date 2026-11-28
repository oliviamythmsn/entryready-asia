/**
 * /other-visas-and-residence/: passport picker (shared with the rest of the site) + the
 * "Other visas and residence" line and guided steps (docs-controller.ts).
 */
import type { ClientData } from '../data/planner-data.ts';
import { initDocsController } from './docs-controller.ts';
import { getSavedPassport, savePassport } from './passport-store.ts';

const data = JSON.parse(document.getElementById('planner-data')!.textContent!) as ClientData;
const byId = new Map(data.passports.map((p) => [p.id, p]));
const picker = document.querySelector<HTMLSelectElement>('[data-picker] select')!;
const saved = getSavedPassport();
if (saved && byId.has(saved)) {
  picker.value = saved;
  picker.dispatchEvent(new Event('change'));
}
const current = () => byId.get(picker.value) ?? data.passports[0]!;
const docs = initDocsController({ data, passport: current(), onChange: () => {} });
picker.addEventListener('change', () => {
  savePassport(picker.value);
  docs.setPassport(current());
});
