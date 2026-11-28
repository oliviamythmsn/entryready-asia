/**
 * Fills the passport-specific parts of a tile or a Visa card in the browser
 * (elements marked data-f="…"). The markup made here mirrors
 * src/components/Chip.astro and VerifiedBadge.astro: keep them in step.
 */
import type { ResolvedRule, PolicyConcession } from '../lib/policy.ts';
import type { Status } from '../data/schema.ts';
import { STATUS_INFO, stayText } from '../lib/status.ts';
import { formatDay, parseDay } from '../lib/dates.ts';
import { EXTRA_DOCS } from '../lib/extra-docs.ts';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const day = (iso: string) => formatDay(parseDay(iso)!);

export function chipHtml(status: Status, big = false): string {
  const info = STATUS_INFO[status];
  return `<span class="chip chip--${info.tone}${big ? ' chip--big' : ''}"><span class="chip-icon" aria-hidden="true">${esc(info.icon)}</span><span>${esc(info.label)}</span></span>`;
}

export function badgeHtml(verified: boolean, lastVerified: string | null, compact = false): string {
  if (verified && lastVerified) {
    return `<span class="badge badge--verified"><span aria-hidden="true">✓</span> Verified <time datetime="${esc(lastVerified)}">${esc(lastVerified)}</time></span>`;
  }
  return `<span class="badge badge--unverified"><span aria-hidden="true">⚠</span>${compact ? 'Not yet verified' : 'Not yet verified, check the official source'}</span>`;
}

const field = (root: ParentNode, name: string) => root.querySelector<HTMLElement>(`[data-f="${name}"]`);

/** Update a destination tile. */
export function fillTile(tile: HTMLElement, rule: ResolvedRule) {
  field(tile, 'stay')!.textContent = stayText(rule.maxStayDays, rule.status).replace('Up to ', '');
  field(tile, 'chip')!.innerHTML = chipHtml(rule.status);
  field(tile, 'needs-check')!.hidden = !rule.needsCheck;
}

/** Update a Visa card and the detail heading/meta around it. */
export function fillDetail(
  root: HTMLElement,
  rule: ResolvedRule,
  passport: { name: string; holderLabel?: string },
  destName: string,
  fullHref: string,
  concessions: PolicyConcession[],
) {
  const holders = passport.holderLabel ?? `${passport.name} passport holders`;
  const set = (name: string, text: string) => {
    const el = field(root, name);
    if (el) el.textContent = text;
  };
  set('heading', `${destName} for ${holders}`);
  field(root, 'meta-verified')!.innerHTML =
    rule.verified && rule.lastVerified ? `<time datetime="${esc(rule.lastVerified)}">${esc(rule.lastVerified)}</time>` : badgeHtml(false, null, true);
  (field(root, 'source') as HTMLAnchorElement).href = rule.sourceUrl;
  set('source-host', new URL(rule.sourceUrl).hostname);
  const full = field(root, 'full-link') as HTMLAnchorElement | null;
  if (full) full.href = fullHref;
  set('full-link-text', `${destName} for ${holders}`);

  const card = root.querySelector<HTMLElement>('[data-visa-card]')!;
  card.querySelector('.card-title')!.textContent = `Visa for ${passport.name} passports`;
  field(card, 'chip')!.innerHTML = chipHtml(rule.status, true);
  set('stay', stayText(rule.maxStayDays, rule.status));
  field(card, 'needs-check')!.hidden = !rule.needsCheck;
  field(card, 'expires')!.hidden = !rule.expiresOn;
  set('expires-date', rule.expiresOn ? day(rule.expiresOn) : '');
  const ended = field(card, 'ended')!;
  ended.hidden = rule.ended.length === 0;
  ended.textContent = rule.ended.map((e) => `A temporary rule ("${e.label}") ended on ${day(e.expiresOn)}.`).join(' ');
  set('action', rule.actionText);
  const notes = field(card, 'notes')!;
  notes.hidden = !rule.notes;
  notes.textContent = rule.notes;
  field(card, 'badge')!.innerHTML = badgeHtml(rule.verified, rule.lastVerified);

  const box = field(card, 'concessions')!;
  box.hidden = concessions.length === 0;
  const docLabel = (id: string) => EXTRA_DOCS.find((d) => d.id === id)?.label.replace(/^A /, 'a ') ?? id;
  box.innerHTML = concessions
    .map(
      (c) =>
        `<div class="notice notice--ok"><span class="notice-icon" aria-hidden="true">+</span><p><strong>If you also hold ${esc(
          c.requiresAny.map(docLabel).join(' or '),
        )}:</strong> ${esc(c.actionText)} <span class="small">${esc(c.notes)}</span></p></div>`,
    )
    .join('');
}
