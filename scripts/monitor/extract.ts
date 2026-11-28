/**
 * Turning a web page into comparable text, and deciding whether a change matters.
 *
 * - extractText(): keeps the main readable text (prefers <main>/<article>), drops
 *   scripts, menus, headers/footers, cookie banners, ads and social buttons.
 * - normaliseForCompare(): also drops "page metadata" lines (Last updated…, ©, visitor
 *   counters, timestamps) so a page that only changed its date is NOT reported.
 *   Dates INSIDE rule text are kept on purpose: "until 31 December 2026" changing
 *   to "until 31 December 2027" is exactly the kind of change we want to see.
 * - changedExcerpt(): only the changed lines plus a little context, to keep the
 *   text sent to Claude (and the cost) small.
 */
import { parse, type HTMLElement } from 'node-html-parser';
import { createHash } from 'node:crypto';

const JUNK_SELECTORS = [
  'script', 'style', 'noscript', 'template', 'svg', 'iframe', 'canvas', 'nav', 'header', 'footer',
  'aside', 'form', 'button', 'select', '[role=navigation]', '[role=banner]', '[role=contentinfo]',
  '[role=search]', '[aria-hidden=true]',
];
/** class/id words that mark non-content blocks (ads, banners, menus…). */
const JUNK_NAME = /(^|[\s_-])(ads?|advert\w*|banner|promo\w*|cookies?|consent|gdpr|popup|modal|share|social|breadcrumbs?|menu|navbar|sidebar|skip|newsletter|subscribe|carousel|slider|ticker)($|[\s_-])/i;

export function extractText(html: string): string {
  const doc = parse(html, { blockTextElements: { script: false, style: false, noscript: false, pre: true } });
  for (const sel of JUNK_SELECTORS) doc.querySelectorAll(sel).forEach((el) => el.remove());
  doc.querySelectorAll('[class],[id]').forEach((el) => {
    if (JUNK_NAME.test(`${el.getAttribute('class') ?? ''} ${el.getAttribute('id') ?? ''}`)) el.remove();
  });
  const main: HTMLElement =
    doc.querySelector('main') ??
    doc.querySelector('[role=main]') ??
    doc.querySelector('article') ??
    doc.querySelector('#content, #main, #main-content, .content, .main-content') ??
    doc.querySelector('body') ??
    doc;
  return tidy(main.structuredText);
}

/** Plain text files (text/plain) only need tidying. */
export function tidy(text: string): string {
  return text
    .replace(/ /g, ' ')
    .split('\n')
    .map((l) => l.replace(/[ \t]+/g, ' ').trim())
    .filter((l) => l.length > 0)
    .join('\n');
}

/** Lines that are page furniture, not content. */
const META_LINE =
  /^(last (updated|modified|reviewed|revised)|(page )?updated( on)?|date (modified|published)|published( on)?|posted( on)?|print(ed)?( this)?|share( this)?|copyright|©|\(c\)|all rights reserved|visitors?( count)?\s*:|hits\s*:|page views?|you are here|back to top|advertisement|sponsored)/i;
const TIME_ONLY = /^\d{1,2}:\d{2}(:\d{2})?\s*(am|pm)?$/i;

export function normaliseForCompare(text: string): string {
  return text
    .split('\n')
    .filter((l) => !META_LINE.test(l) && !TIME_ONLY.test(l))
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join('\n');
}

export const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

/** Words that suggest a line is about entry rules (used to skip irrelevant edits like news tickers). */
const RELEVANT = /visa|exempt|days?\b|passport|arriv|entry|enter|permit|stay|national|citizen|custom|transit|fee|card|declar|ticket|valid|e-?visa|apply|applica|require|until|effective|extend|suspend|temporar|eligib|countr|resident|border|immigra|traveller|traveler|tourist/i;

export interface Excerpt {
  removed: string[];
  added: string[];
  /** Old text around the changes (changed lines plus 2 lines of context). */
  oldExcerpt: string;
  newExcerpt: string;
  /** true if any changed line looks like it is about entry rules. */
  relevant: boolean;
}

const MAX_EXCERPT_CHARS = 8000;

export function changedExcerpt(oldText: string, newText: string): Excerpt {
  // Same clean-up as the change check, so "Last updated" lines never reach Claude.
  const oldLines = normaliseForCompare(oldText).split('\n');
  const newLines = normaliseForCompare(newText).split('\n');
  const oldSet = new Set(oldLines);
  const newSet = new Set(newLines);
  const removedIdx = oldLines.flatMap((l, i) => (newSet.has(l) ? [] : [i]));
  const addedIdx = newLines.flatMap((l, i) => (oldSet.has(l) ? [] : [i]));
  const removed = removedIdx.map((i) => oldLines[i]!);
  const added = addedIdx.map((i) => newLines[i]!);
  return {
    removed,
    added,
    oldExcerpt: withContext(oldLines, removedIdx),
    newExcerpt: withContext(newLines, addedIdx),
    relevant: [...removed, ...added].some((l) => RELEVANT.test(l)),
  };
}

/** The changed lines plus 2 lines either side, with "…" between separate regions, capped in size. */
function withContext(lines: string[], idx: number[], ctx = 2): string {
  if (!idx.length) return '';
  const keep = new Set<number>();
  for (const i of idx) for (let j = Math.max(0, i - ctx); j <= Math.min(lines.length - 1, i + ctx); j++) keep.add(j);
  const out: string[] = [];
  let last = -2;
  for (const i of [...keep].sort((a, b) => a - b)) {
    if (i !== last + 1) out.push('…');
    out.push(lines[i]!);
    last = i;
  }
  const text = out.join('\n');
  return text.length > MAX_EXCERPT_CHARS ? `${text.slice(0, MAX_EXCERPT_CHARS)}\n[… trimmed …]` : text;
}
