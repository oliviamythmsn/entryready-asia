/**
 * Passport + country pages (/india-passport/taiwan/): applies the traveller's saved visas and
 * residence cards (this browser only) to the Visa card, and runs the "You may not need a visa"
 * question. The shared data (/entry-data.json) is fetched only when needed: when documents are
 * saved, or when the visitor taps "Yes, add it".
 */
import type { ClientData } from '../data/planner-data.ts';
import { clientPairPath, namesFrom, schengenFrom } from '../data/planner-data.ts';
import { getResult, todayIsoLocal } from '../lib/documents.ts';
import { initDocsController, type DocsController } from './docs-controller.ts';
import { answeredNo, loadDocuments, setAnswer } from './documents-store.ts';
import { fillDetail } from './rule-view.ts';

const found = document.querySelector<HTMLElement>('[data-pair-passport]');
if (found) {
  const root: HTMLElement = found;
  const destId = root.dataset.detail!;
  const passportId = root.dataset.pairPassport!;
  const callout = root.querySelector<HTMLElement>('[data-f="callout"]');
  const answered = root.querySelector<HTMLElement>('[data-f="callout-answered"]');
  const hasText = Boolean(root.querySelector('[data-f="callout-text"]')?.textContent?.trim());
  let controller: DocsController | null = null;
  let loading: Promise<DocsController> | null = null;

  /** Before the data is loaded: show the build-time callout unless answered "No" or documents are saved. */
  const showStatic = () => {
    if (!callout || !answered || !hasText) return;
    const no = answeredNo(destId);
    callout.hidden = no || loadDocuments().length > 0;
    answered.hidden = !no || loadDocuments().length > 0;
  };

  function boot(): Promise<DocsController> {
    loading ??= fetch('/entry-data.json')
      .then((r) => r.json() as Promise<ClientData>)
      .then((data) => {
        const passport = data.passports.find((p) => p.id === passportId)!;
        const dest = data.destinations[destId]!;
        const names = namesFrom(data.passports);
        const schengen = schengenFrom(data.passports);
        const redraw = () => {
          const documents = controller?.documents() ?? [];
          const ev = getResult(passport, dest, documents, null, { today: todayIsoLocal(), names, schengen });
          fillDetail(root, ev, passport, dest.name, clientPairPath(passport.slug, dest.id), names, { destId, hasDocuments: documents.length > 0 });
          // Tell the journey (country.ts) the final result, so the verdict and steps follow.
          document.dispatchEvent(new CustomEvent('entryready:rule', { detail: ev.finalResult }));
        };
        controller = initDocsController({ data, passport, onChange: redraw });
        redraw();
        return controller;
      });
    return loading;
  }

  if (loadDocuments().length) void boot();
  else {
    showStatic();
    // Until the data is loaded, handle the callout buttons here (the controller takes over after).
    root.addEventListener('click', (e) => {
      if (controller) return;
      const t = e.target as HTMLElement;
      if (t.closest('[data-docs-yes]')) {
        e.stopPropagation();
        void boot().then((c) => c.openAdd());
      } else if (t.closest('[data-docs-no]') || t.closest('[data-docs-change]')) {
        e.stopPropagation();
        const no = Boolean(t.closest('[data-docs-no]'));
        setAnswer(destId, no);
        showStatic();
        root.querySelector<HTMLElement>(no ? '[data-docs-change]' : '[data-docs-yes]')?.focus();
      }
    });
  }
}
