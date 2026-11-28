/**
 * OUTSIDE LINKS: one set of rules for every link that leaves the site.
 * - the full https URL straight to the page (no redirect or tracking services)
 * - opens in a new tab with rel="noopener noreferrer"
 * - the link text names the destination domain, e.g. "Open tdac.immigration.go.th (free)"
 * Used by src/components/ExternalLink.astro (pages) and by browser scripts
 * (trip planner checklist, home page), and checked by `npm run check-data`.
 */

export const EXTERNAL_REL = 'noopener noreferrer';

/** "https://www.ica.gov.sg/x" → "ica.gov.sg" (the part people recognise in the address bar). */
export function linkDomain(url: string): string {
  return new URL(url).hostname.replace(/^www\./, '');
}

/** Query parameters that only exist for tracking; links must not carry them. */
const TRACKING = /^(utm_|fbclid$|gclid$|mc_|ref$|ref_src$)/i;

/** Problems with an outside link (empty = fine). */
export function linkProblems(url: string): string[] {
  const problems: string[] = [];
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return ['not a full URL'];
  }
  if (u.protocol !== 'https:') problems.push('not https');
  if ([...u.searchParams.keys()].some((k) => TRACKING.test(k))) problems.push('has tracking parameters');
  if (/(^|\.)(bit\.ly|tinyurl\.com|t\.co|goo\.gl|ow\.ly|lnkd\.in)$/i.test(u.hostname)) problems.push('link shortener (redirect)');
  return problems;
}

/** Builds an outside link in the browser (same rules as ExternalLink.astro). */
export function externalLinkNode(url: string, text: string, className = ''): HTMLAnchorElement {
  const a = document.createElement('a');
  if (className) a.className = className;
  a.href = url;
  a.target = '_blank';
  a.rel = EXTERNAL_REL;
  a.textContent = text;
  const sr = document.createElement('span');
  sr.className = 'sr-only';
  sr.textContent = ' (opens in a new tab)';
  a.append(sr);
  return a;
}
