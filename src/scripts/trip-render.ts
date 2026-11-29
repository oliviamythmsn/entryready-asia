/**
 * Draws trip stop cards (dark header + dated checklist) and the combined
 * "everything in date order" list. Shared by the trip planner and the home
 * page preview so both look the same. All text is set with textContent
 * (never innerHTML), so nothing typed or stored can inject HTML.
 */
import { placeFor } from '../lib/arrival-window.ts';
import { externalLinkNode, linkDomain } from '../lib/links.ts';
import type { ChecklistTask, PlannerDestination, TripStop } from '../lib/checklist.ts';
import { addDays, formatDay, formatShort, parseDay } from '../lib/dates.ts';
import { warningIconNode } from '../lib/warning-icon.ts';

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

type OnDone = (taskId: string, done: boolean, focusId: string) => void;


/** "Landing in Bali · " for countries with several time zones (the airport matters); "" otherwise. */
function placeText(dest: PlannerDestination, entryPointId?: string): string {
  if (new Set(dest.entryPoints.map((e) => e.timezone)).size < 2) return '';
  const p = placeFor(dest, entryPointId);
  return p.unsure ? 'Airport not chosen yet · ' : `Landing in ${p.entry.city} · `;
}
/** One checklist row: date (accent colour) on the left, title + detail + flags on the right. */
function taskItem(t: ChecklistTask, place?: string, onDone?: OnDone, idPrefix = 'card'): HTMLLIElement {
  const item = el('li', `check-item check-item--${t.kind}${t.done ? ' is-done' : ''}`);
  const date = el('span', 'check-date', formatShort(parseDay(t.date)!));
  const body = el('div');
  if (place) body.append(el('p', 'check-place', place));
  const title = el('p', 'check-title', t.title);
  if (t.kind === 'warning') title.prepend(warningIconNode());
  body.append(title);
  body.append(el('p', 'check-detail', t.detail));
  const flags = el('p', 'check-flags');
  if (t.done) flags.append(el('span', 'tag tag--done', '✓ Done'));
  if (t.overdue) flags.append(el('span', 'tag tag--overdue', 'Overdue'));
  if (t.kind === 'warning') flags.append(el('span', 'tag tag--warning', 'Warning'));
  if (!t.verified) {
    const badge = el('span', 'badge badge--unverified', ' Not yet verified');
    badge.prepend(warningIconNode());
    flags.append(badge);
  }
  if (t.url) {
    // Arrival cards are free on the official site; say so, since look-alike sites charge.
    const text = `Open ${linkDomain(t.url)}${t.kind === 'arrival_card' ? ' (free)' : ''}`;
    flags.append(externalLinkNode(t.url, text, 'official-link'));
  }
  if (flags.childElementCount) body.append(flags);
  // "Done" checkbox (arrival cards, planner only). The label is the tap target (44px).
  if (onDone && t.doneable) {
    const id = `done-${idPrefix}-${t.id.replace(/[^a-z0-9-]/gi, '-')}`;
    const label = el('label', 'done-check');
    const box = el('input');
    box.type = 'checkbox';
    box.id = id;
    box.checked = Boolean(t.done);
    box.addEventListener('change', () => onDone(t.id, box.checked, id));
    label.htmlFor = id;
    label.append(box, el('span', '', 'Done'), el('span', 'sr-only', `: ${t.title}`));
    body.append(label);
  }
  item.append(date, body);
  return item;
}

export interface StopCardOptions {
  /** If given, each card gets a "Remind me" toggle that calls this. */
  onRemind?: (stopId: string, on: boolean) => void;
  /** Link to the passport + country page for a destination. */
  pageHref?: (destinationId: string) => string;
  /** If given, arrival-card rows get a "Done" checkbox that calls this. */
  onDone?: OnDone;
}

/** Stop cards in the traveller's own order. Incomplete stops are skipped. */
export function renderStopCards(
  list: HTMLElement,
  stops: TripStop[],
  tasks: ChecklistTask[],
  destinations: Record<string, PlannerDestination>,
  options: StopCardOptions = {},
) {
  list.innerHTML = '';
  for (const stop of stops) {
    const dest = destinations[stop.destinationId];
    const arrival = parseDay(stop.arrival);
    if (!dest || !arrival) continue;
    const leave = addDays(arrival, stop.nights);
    const card = el('li', 'stop-card');

    const head = el('div', 'stop-card-head');
    head.append(
      el('h3', '', dest.name),
      el('p', '', `${placeText(dest, stop.entryPointId)}${formatShort(arrival)} – ${formatDay(leave)} · ${stop.nights} night${stop.nights === 1 ? '' : 's'}`),
    );

    const body = el('div', 'stop-card-body');
    const items = el('ul', 'check-list');
    const mine = tasks.filter((t) => t.stopId === stop.id);
    for (const t of mine) items.append(taskItem(t, undefined, options.onDone, 'card'));
    if (!mine.length) items.append(el('li', 'check-item', 'Nothing to do before you arrive.'));
    body.append(items);

    const foot = el('div', 'stop-card-foot');
    if (options.pageHref) {
      const link = el('a', 'text-link', `All ${dest.name} rules →`);
      link.href = options.pageHref(dest.id);
      foot.append(link);
    }
    if (options.onRemind) {
      const wrap = el('div');
      const btn = el('button', 'btn btn--outline btn--small toggle', 'Remind me');
      btn.type = 'button';
      btn.setAttribute('aria-pressed', String(Boolean(stop.remind)));
      btn.setAttribute('aria-label', `Remind me about ${dest.name}`);
      btn.addEventListener('click', () => {
        const on = btn.getAttribute('aria-pressed') !== 'true';
        btn.setAttribute('aria-pressed', String(on));
        options.onRemind!(stop.id, on);
      });
      wrap.append(btn, el('p', 'field-hint', 'Email reminders coming soon. Saved only in this browser on your device. Never sent to us.'));
      foot.append(wrap);
    }
    if (foot.childElementCount) body.append(foot);

    card.append(head, body);
    list.append(card);
  }
}

/** The combined list for the whole trip, in date order, with the place on each row. */
export function renderTimeline(
  list: HTMLElement,
  stops: TripStop[],
  tasks: ChecklistTask[],
  destinations: Record<string, PlannerDestination>,
  options: { onDone?: OnDone } = {},
) {
  list.innerHTML = '';
  const place = new Map(stops.map((s) => [s.id, destinations[s.destinationId]?.name ?? '']));
  for (const t of tasks) list.append(taskItem(t, place.get(t.stopId), options.onDone, 'list'));
}
