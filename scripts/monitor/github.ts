/**
 * Git and GitHub helpers for the monitor (only used with --github, i.e. in GitHub Actions).
 * Uses git and the GitHub CLI "gh", which GitHub's runners have pre-installed.
 * Authentication: GH_TOKEN (the workflow's automatic GITHUB_TOKEN). No personal token needed.
 */
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const sh = (cmd: string, args: string[]) => execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const gh = (args: string[]) => sh('gh', args);

export const LABEL_CHANGE = 'source-change';
export const LABEL_MANUAL = 'check-manually';

export function ensureLabels() {
  // --force updates the label if it already exists, so this is safe to run every time.
  gh(['label', 'create', LABEL_CHANGE, '--color', '2d6a4f', '--description', 'An official source page changed', '--force']);
  gh(['label', 'create', LABEL_MANUAL, '--color', 'c8a000', '--description', 'Source pages the monitor could not read', '--force']);
}

/** Is there already an open pull request from this branch? */
export function openPrFor(branch: string): string | null {
  const out = gh(['pr', 'list', '--head', branch, '--state', 'open', '--json', 'url', '--jq', '.[0].url // ""']);
  return out || null;
}

/**
 * Creates a branch from origin/main with the given changes, pushes it and opens a pull request.
 * `writeChanges` makes the file changes and returns the paths to commit.
 */
export function openPullRequest(opts: {
  branch: string;
  title: string;
  /** Called after writeChanges, so the description can describe what was changed. */
  body: () => string;
  writeChanges: () => string[];
}): string {
  sh('git', ['checkout', '-B', opts.branch, 'origin/main']);
  try {
    const paths = opts.writeChanges();
    sh('git', ['add', '--', ...paths]);
    sh('git', ['commit', '-m', opts.title]);
    sh('git', ['push', '--force', 'origin', opts.branch]);
    const bodyFile = join(tmpdir(), `pr-${Date.now()}.md`);
    writeFileSync(bodyFile, opts.body());
    return gh(['pr', 'create', '--base', 'main', '--head', opts.branch, '--title', opts.title, '--body-file', bodyFile, '--label', LABEL_CHANGE]);
  } finally {
    sh('git', ['checkout', '--force', 'main']);
  }
}

/** Commits files on main and pushes (used for first-time snapshots and harmless page changes). */
export function commitToMain(paths: string[], message: string) {
  if (!paths.length) return;
  sh('git', ['add', '--', ...paths]);
  if (!sh('git', ['status', '--porcelain', '--', ...paths])) return;
  sh('git', ['commit', '-m', message]);
  sh('git', ['pull', '--rebase', 'origin', 'main']);
  sh('git', ['push', 'origin', 'HEAD:main']);
}

export interface ManualItem {
  url: string;
  title: string;
  reason: string;
  detail: string;
  usedBy: string;
  lastTried: string;
}

/** Monday of this week (UTC), YYYY-MM-DD. */
export function weekStart(date = new Date()): string {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

/**
 * Keeps ONE issue per week listing pages that could not be read. Each run merges its
 * failures into the issue (state kept in a hidden JSON comment in the issue body).
 */
export function updateManualIssue(items: ManualItem[]): string | null {
  if (!items.length) return null;
  const title = `Check manually: source pages the monitor could not read (week of ${weekStart()})`;
  const existing = gh(['issue', 'list', '--label', LABEL_MANUAL, '--state', 'open', '--search', `"${title}" in:title`, '--json', 'number,body', '--jq', '.[0] // empty']);
  let merged = new Map<string, ManualItem>();
  let number: string | null = null;
  if (existing) {
    const issue = JSON.parse(existing) as { number: number; body: string };
    number = String(issue.number);
    const m = /<!-- monitor-data: (.*?) -->/s.exec(issue.body);
    if (m) merged = new Map((JSON.parse(m[1]!) as ManualItem[]).map((i) => [i.url, i]));
  }
  for (const item of items) merged.set(item.url, item);
  const rows = [...merged.values()]
    .sort((a, b) => a.title.localeCompare(b.title))
    .map((i) => `| [${i.title.replace(/\|/g, '/')}](${i.url}) | ${i.reason}: ${i.detail.replace(/\|/g, '/')} | ${i.usedBy} | ${i.lastTried} |`);
  const body = `The daily source monitor could not read these official pages automatically this week. Please open each one in your browser and check whether anything changed for the entries listed.

| Page | Problem | Used by | Last tried |
|---|---|---|---|
${rows.join('\n')}

Common reasons: **blocked** (the site refuses automated visits), **pdf** (the rules are in a PDF), **no-text** (the page needs JavaScript), **unreachable** (timeouts). When you have checked a page, tick it off here; a new issue is started each week.

<!-- monitor-data: ${JSON.stringify([...merged.values()])} -->`;
  const bodyFile = join(tmpdir(), `issue-${Date.now()}.md`);
  writeFileSync(bodyFile, body);
  if (number) {
    gh(['issue', 'edit', number, '--body-file', bodyFile]);
    return number;
  }
  return gh(['issue', 'create', '--title', title, '--label', LABEL_MANUAL, '--body-file', bodyFile]);
}
