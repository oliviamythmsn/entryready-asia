/**
 * Rule changes in the browser:
 * - marks changes for countries the visitor follows ("Following" tag + highlight)
 * - home page: a list with data-reveal-followed shows the first few changes plus any
 *   hidden ones for followed countries
 * - /rule-changes/: filter by country (also from ?country=japan in the address)
 * Following is stored on this device only (see toggles.ts, including the TODO for email alerts).
 */
import { followedCountries } from './toggles.ts';

function highlight() {
  const followed = followedCountries();
  document.querySelectorAll<HTMLElement>('[data-change-list]').forEach((list) => {
    const reveal = list.closest('[data-reveal-followed]') !== null;
    list.querySelectorAll<HTMLElement>('li[data-change]').forEach((item) => {
      const on = followed.has(item.dataset.country ?? '');
      item.classList.toggle('update-card--followed', on);
      item.querySelector<HTMLElement>('[data-following]')!.hidden = !on;
      if (reveal && on) item.hidden = false;
    });
  });
}

/** Country filter on the rule changes page. */
function initFilter() {
  const select = document.querySelector<HTMLSelectElement>('[data-change-filter]');
  if (!select) return;
  const status = document.querySelector<HTMLElement>('[data-filter-status]')!;
  const items = [...document.querySelectorAll<HTMLElement>('li[data-change]')];
  const follows = [...document.querySelectorAll<HTMLElement>('[data-follow-for]')];

  const apply = (updateUrl: boolean) => {
    const country = select.value;
    let shown = 0;
    for (const item of items) {
      item.hidden = Boolean(country) && item.dataset.country !== country;
      if (!item.hidden) shown++;
    }
    for (const f of follows) f.hidden = f.dataset.followFor !== country;
    const name = select.selectedOptions[0]?.textContent?.trim();
    status.textContent = country
      ? shown
        ? `${shown} change${shown === 1 ? '' : 's'} for ${name}.`
        : `No rule changes recorded for ${name} yet.`
      : `${shown} change${shown === 1 ? '' : 's'}, newest first.`;
    if (updateUrl) {
      const url = new URL(location.href);
      if (country) url.searchParams.set('country', country);
      else url.searchParams.delete('country');
      history.replaceState(null, '', url);
    }
  };

  const fromUrl = new URL(location.href).searchParams.get('country');
  if (fromUrl && [...select.options].some((o) => o.value === fromUrl)) select.value = fromUrl;
  select.addEventListener('change', () => apply(true));
  apply(false);
}

highlight();
initFilter();
document.addEventListener('entryready:toggle', highlight);
