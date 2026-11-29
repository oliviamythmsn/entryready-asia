/**
 * Country overview (/thailand/): "Find your passport" → that passport's page for this country.
 * Choosing a passport in the combobox goes straight there; the button does the same.
 */
const form = document.querySelector<HTMLFormElement>('[data-overview-find]');
if (form) {
  const slugs = JSON.parse(form.querySelector('[data-slugs]')!.textContent!) as Record<string, string>;
  const select = form.querySelector<HTMLSelectElement>('[data-picker] select')!;
  const dest = form.dataset.dest!;
  const go = () => {
    const slug = slugs[select.value];
    if (slug) location.href = `/${slug}-passport/${dest}/`;
  };
  select.addEventListener('change', go);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (select.value) go();
    else form.querySelector<HTMLInputElement>('[role="combobox"]')?.focus();
  });
}
