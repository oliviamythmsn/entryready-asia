/**
 * Explains "Not yet verified" ONCE per page, right where it first appears, with a link to
 * About & how we verify. Watches for lists drawn later in the browser (e.g. My trip).
 */
const TEXT = "Not yet verified means a person hasn't yet compared it with the official page.";

function place() {
  if (document.querySelector('[data-verify-explainer]')) return;
  const first = document.querySelector<HTMLElement>('.trust-banner--warn, .badge--unverified');
  if (!first) return;
  const p = document.createElement('p');
  p.className = 'verify-explainer';
  p.dataset.verifyExplainer = '';
  p.append(TEXT + ' ');
  const a = document.createElement('a');
  a.href = '/about/#verify';
  a.textContent = 'How we verify';
  p.append(a);
  // After the banner itself, or after the line/row that holds the badge.
  const anchor = first.classList.contains('trust-banner--warn') ? first : (first.closest('p, li, div') ?? first);
  anchor.after(p);
}

export function initVerifyExplainer() {
  place();
  let pending = false;
  new MutationObserver(() => {
    if (pending || document.querySelector('[data-verify-explainer]')) return;
    pending = true;
    requestAnimationFrame(() => {
      pending = false;
      place();
    });
  }).observe(document.body, { childList: true, subtree: true });
}
