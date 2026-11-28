/**
 * The ONE warning icon used across the site: a yellow triangle with a dark exclamation
 * mark, as inline SVG (no image request, sharp at any size, scales with the text).
 * Exposed to screen readers as an image named "Warning".
 * Used by src/components/WarningIcon.astro (pages) and by browser scripts that build
 * warnings on the fly (trip planner, home page), so every warning looks the same.
 * Never use a plain "!" or "⚠" character for a warning.
 */
export function warningIconSvg(extraClass = ''): string {
  return (
    `<svg class="warning-icon${extraClass ? ` ${extraClass}` : ''}" role="img" aria-label="Warning" viewBox="0 0 24 24" width="20" height="20">` +
    '<path d="M12 2.5 L23 21.5 H1 Z" fill="#f2c200" stroke="#15171c" stroke-width="1.5" stroke-linejoin="round"/>' +
    '<rect x="10.9" y="8.5" width="2.2" height="7" rx="1.1" fill="#15171c"/>' +
    '<circle cx="12" cy="18.3" r="1.3" fill="#15171c"/>' +
    '</svg>'
  );
}

/** Same icon as a DOM element (for scripts that build nodes instead of HTML strings). */
export function warningIconNode(extraClass = ''): Element {
  const t = document.createElement('template');
  t.innerHTML = warningIconSvg(extraClass);
  return t.content.firstElementChild!;
}
