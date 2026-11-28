/**
 * Fills the passport-specific parts of a tile or a Visa card in the browser
 * (elements marked data-f="…"). The markup made here mirrors
 * src/components/Chip.astro, VerifiedBadge.astro and VisaCard.astro: keep them in step.
 *
 * Everything is driven by a DocumentEvaluation (src/lib/documents.ts):
 * the passport rule, plus what the traveller's other visas or residence change.
 */
import { linkDomain } from '../lib/links.ts';
import { warningIconSvg } from '../lib/warning-icon.ts';
import type { Status } from '../data/schema.ts';
import { STATUS_INFO, stayText } from '../lib/status.ts';
import { formatDay, parseDay } from '../lib/dates.ts';
import { effectiveRule, hintText, type DocumentEvaluation, type Names } from '../lib/documents.ts';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const day = (iso: string) => formatDay(parseDay(iso)!);

export function chipHtml(status: Status, big = false): string {
  const info = STATUS_INFO[status];
  return `<span class="chip chip--${info.tone}${big ? ' chip--big' : ''}"><span class="chip-icon" aria-hidden="true">${esc(info.icon)}</span><span>${esc(info.label)}</span></span>`;
}
/** Chip for returning residents (not a visa status). */
const residentChip = (big = false) =>
  `<span class="chip chip--home${big ? ' chip--big' : ''}"><span class="chip-icon" aria-hidden="true">⌂</span><span>Returning resident</span></span>`;

export function badgeHtml(verified: boolean, lastVerified: string | null, compact = false): string {
  if (verified && lastVerified) {
    return `<span class="badge badge--verified"><span aria-hidden="true">✓</span> Verified <time datetime="${esc(lastVerified)}">${esc(lastVerified)}</time></span>`;
  }
  return `<span class="badge badge--unverified">${warningIconSvg()} ${compact ? 'Not yet verified' : 'Not yet verified, check the official source'}</span>`;
}

const field = (root: ParentNode, name: string) => root.querySelector<HTMLElement>(`[data-f="${name}"]`);

/** Update a destination tile. */
export function fillTile(tile: HTMLElement, ev: DocumentEvaluation) {
  const rule = effectiveRule(ev);
  if (!rule) {
    field(tile, 'stay')!.textContent = 'Resident';
    field(tile, 'chip')!.innerHTML = residentChip();
    field(tile, 'needs-check')!.hidden = true;
  } else {
    field(tile, 'stay')!.textContent = stayText(rule.maxStayDays, rule.status).replace('Up to ', '');
    field(tile, 'chip')!.innerHTML = chipHtml(rule.status);
    field(tile, 'needs-check')!.hidden = !rule.needsCheck;
  }
  const note = field(tile, 'doc-note');
  if (note) {
    const doc = ev.resident?.document ?? ev.applied?.document;
    note.hidden = !doc;
    note.textContent = doc ? `With your ${doc}` : '';
  }
}

/** Update a Visa card and the detail heading/meta around it. */
export function fillDetail(
  root: HTMLElement,
  ev: DocumentEvaluation,
  passport: { name: string; holderLabel?: string },
  destName: string,
  fullHref: string,
  names: Names,
) {
  const holders = passport.holderLabel ?? `${passport.name} passport holders`;
  const set = (name: string, text: string) => {
    const el = field(root, name);
    if (el) el.textContent = text;
  };
  const rule = effectiveRule(ev);
  const shown = rule ?? ev.base;
  const rr = ev.resident?.rule;

  set('heading', `${destName} for ${holders}`);
  const verified = rr ? rr.verified : shown.verified;
  const lastVerified = rr ? rr.lastVerified : shown.lastVerified;
  const source = rr ? rr.sourceUrl : shown.sourceUrl;
  field(root, 'meta-verified')!.innerHTML =
    verified && lastVerified ? `<time datetime="${esc(lastVerified)}">${esc(lastVerified)}</time>` : badgeHtml(false, null, true);
  (field(root, 'source') as HTMLAnchorElement).href = source;
  field(root, 'source')!.querySelector('[data-link-domain]')!.textContent = linkDomain(source);
  const full = field(root, 'full-link') as HTMLAnchorElement | null;
  if (full) full.href = fullHref;
  set('full-link-text', `${destName} for ${holders}`);

  const card = root.querySelector<HTMLElement>('[data-visa-card]')!;
  card.querySelector('.card-title')!.textContent = `Visa for ${passport.name} passports`;

  // Status, stay, action, notes: resident rules, or the concession / passport rule.
  field(card, 'chip')!.innerHTML = rr ? residentChip(true) : chipHtml(shown.status, true);
  set('stay', rr ? 'While your permit is valid' : stayText(shown.maxStayDays, shown.status));
  field(card, 'needs-check')!.hidden = Boolean(rr) || !shown.needsCheck;
  field(card, 'expires')!.hidden = Boolean(rr) || !shown.expiresOn;
  set('expires-date', !rr && shown.expiresOn ? day(shown.expiresOn) : '');
  const ended = field(card, 'ended')!;
  ended.hidden = Boolean(rr) || shown.ended.length === 0;
  ended.textContent = shown.ended.map((e) => `A temporary rule ("${e.label}") ended on ${day(e.expiresOn)}.`).join(' ');
  set('action', rr ? rr.actionText : shown.actionText);
  // "Apply on <site>": only when the rule has an official application page (applyUrl).
  const applyWrap = field(card, 'apply-wrap')!;
  const applyUrl = rr ? null : shown.applyUrl;
  applyWrap.hidden = !applyUrl;
  if (applyUrl) {
    const apply = field(card, 'apply') as HTMLAnchorElement;
    apply.href = applyUrl;
    apply.querySelector('[data-link-domain]')!.textContent = linkDomain(applyUrl);
  }
  const notes = field(card, 'notes')!;
  const notesText = rr ? rr.notes : shown.notes;
  notes.hidden = !notesText;
  notes.textContent = notesText;
  field(card, 'badge')!.innerHTML = badgeHtml(verified, lastVerified);

  // Returning resident details.
  const resident = field(card, 'resident')!;
  resident.hidden = !rr;
  resident.innerHTML = rr
    ? `<div><dt>Re-entry permit</dt><dd>${esc(rr.reEntryPermit)}</dd></div><div><dt>Arrival card</dt><dd>${esc(rr.arrivalCard)}</dd></div>`
    : '';

  // Which document made the difference.
  const result = field(card, 'doc-result')!;
  if (ev.resident) {
    result.hidden = false;
    result.innerHTML = `<span class="notice-icon" aria-hidden="true">✓</span><div><p><strong>Because of your ${esc(ev.resident.document)}</strong> (valid until ${esc(day(ev.resident.validUntil))}), resident rules apply instead of tourist rules.</p><p>Carry your physical residence card or permit with your passport.</p></div>`;
  } else if (ev.applied) {
    const b = ev.base;
    const base = `${STATUS_INFO[b.status].label}${b.maxStayDays ? `, up to ${b.maxStayDays} days` : ''}`;
    result.hidden = false;
    result.innerHTML = `<span class="notice-icon" aria-hidden="true">✓</span><div><p><strong>Because of your ${esc(ev.applied.document)}</strong> (valid until ${esc(day(ev.applied.validUntil))}). Without it: ${esc(base)}.</p><p>Carry the physical visa or card: officers and airlines will ask to see it.</p></div>`;
  } else {
    result.hidden = true;
    result.innerHTML = '';
  }

  // Entered documents that don't count.
  const problems = field(card, 'doc-problems')!;
  problems.hidden = ev.problems.length === 0;
  problems.innerHTML = ev.problems.length
    ? `${warningIconSvg('notice-icon')}<div>${ev.problems
        .map((p) => `<p><strong>Your ${esc(p.document)} doesn't apply here.</strong> ${esc(p.reason)}</p>`)
        .join('')}</div>`
    : '';

  // "Visa required — unless you hold a valid …. Add it?"
  const hint = field(card, 'doc-hint')!;
  const sentence = hintText(ev, names, (s) => STATUS_INFO[s].label);
  hint.hidden = !sentence;
  set('doc-hint-text', sentence);
}
