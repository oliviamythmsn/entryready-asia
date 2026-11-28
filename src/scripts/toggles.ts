/**
 * On/off toggle buttons (Follow a country, Remind me).
 * Each button has data-toggle="<key>" and aria-pressed. The choice is saved in
 * localStorage on this device only. Nothing is sent anywhere; the alert and
 * reminder features themselves are not built yet.
 */
const KEY = 'entryready:toggles';

/*
 * TODO (email alerts for followed countries): today "follow:<country>" toggles are only
 * stored on this device and used to highlight changes (src/scripts/changes.ts).
 * To send email alerts later:
 *   1. add an email sign-up (double opt-in) that stores { email, countries[] } server-side
 *      (e.g. a Cloudflare Worker + D1/KV, or Resend audiences),
 *   2. when a new entry is added to data/changes.json, a GitHub Action / Worker sends it
 *      to subscribers of that country (the RSS feed /rule-changes/rss.xml already lists them),
 *   3. keep the "verified" badge in the email: unverified changes must say so.
 */

function load(): Record<string, boolean> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, boolean>;
  } catch {
    return {};
  }
}
function save(state: Record<string, boolean>) {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    /* storage unavailable */
  }
}

/** Set up every toggle inside `root` (call again for buttons added later). */
export function initToggles(root: ParentNode = document) {
  const state = load();
  root.querySelectorAll<HTMLButtonElement>('button[data-toggle]').forEach((btn) => {
    if (btn.dataset.toggleReady) return;
    btn.dataset.toggleReady = '1';
    const key = btn.dataset.toggle!;
    btn.setAttribute('aria-pressed', String(Boolean(state[key])));
    btn.addEventListener('click', () => {
      const s = load();
      s[key] = btn.getAttribute('aria-pressed') !== 'true';
      save(s);
      // Update every button with the same key (a country can appear twice on a page).
      document.querySelectorAll<HTMLButtonElement>(`button[data-toggle="${CSS.escape(key)}"]`).forEach((b) => {
        b.setAttribute('aria-pressed', String(s[key]));
      });
      // Let other scripts react (e.g. highlight a newly followed country's changes).
      document.dispatchEvent(new CustomEvent('entryready:toggle', { detail: { key, on: s[key] } }));
    });
  });
}

/** Country ids the visitor follows (toggles saved as "follow:<country>"). */
export function followedCountries(): Set<string> {
  const state = load();
  return new Set(
    Object.entries(state)
      .filter(([key, on]) => on && key.startsWith('follow:'))
      .map(([key]) => key.slice('follow:'.length)),
  );
}
