/**
 * DAILY SOURCE MONITOR
 *
 *   npm run monitor                       check every source, report only (writes nothing)
 *   npm run monitor -- --save             also save new/harmless snapshots locally
 *   npm run monitor -- --only mofa.go.jp  only URLs containing this text
 *   npm run monitor -- --no-ai            never call Claude (show the changed text only)
 *   npm run monitor -- --github           what GitHub Actions runs: commits snapshots,
 *                                         opens pull requests, updates the weekly issue
 *
 * For each official source URL in /data:
 *   1. download the page and keep its main readable text
 *   2. compare with the saved snapshot in /monitor/snapshots/ (ignoring whitespace and
 *      "last updated" / copyright / counter lines)
 *   3. new page → save a first snapshot. Unchanged → nothing.
 *      Changed, but no changed line is about entry rules → save the new snapshot quietly.
 *      Changed and relevant → ask Claude (changed lines only) → open a pull request with
 *      the summary, the source link, the changed text and a suggested data edit, where
 *      every edited rule is "verified": false. You review and merge.
 *   4. pages that can't be read (blocked, PDF, JavaScript-only…) → weekly "check manually" issue.
 *
 * Costs: Claude is only called for relevant text changes, with only the changed lines,
 * at most MONITOR_MAX_AI times per run (default 10).
 */
import { readFileSync, appendFileSync } from 'node:fs';
import { collectSources, type Source } from './monitor/sources.ts';
import { fetchPage } from './monitor/fetch-page.ts';
import { changedExcerpt, type Excerpt } from './monitor/extract.ts';
import { compareHash, readSnapshot, slugFor, writeSnapshot } from './monitor/snapshots.ts';
import { analyseChange, MODEL, type AnalysisResult } from './monitor/ai.ts';
import { applyEdits, type EditOutcome } from './monitor/edits.ts';
import { commitToMain, ensureLabels, openPrFor, openPullRequest, sh, updateManualIssue, type ManualItem } from './monitor/github.ts';

/* ---------- Options ---------- */
const args = process.argv.slice(2);
const flag = (name: string) => args.includes(name);
const option = (name: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const GITHUB = flag('--github');
const SAVE = GITHUB || flag('--save');
const NO_AI = flag('--no-ai') || process.env.MONITOR_NO_AI === 'true';
const ONLY = option('--only') || process.env.MONITOR_ONLY || '';
const MAX_AI = Number(option('--max-ai') ?? process.env.MONITOR_MAX_AI ?? 10);
const today = new Date().toISOString().slice(0, 10);

/* ---------- Helpers ---------- */
const log = (...m: unknown[]) => console.log(...m);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const usedBy = (s: Source) => [...new Set(s.refs.map((r) => r.country))].join(', ');

const passportList = (JSON.parse(readFileSync('data/passports.json', 'utf8')).passports as { id: string; name: string }[])
  .map((p) => `${p.id}=${p.name}`)
  .join('; ');

/** The data entries citing this source, as compact JSON for Claude. */
function referencesFor(source: Source): string {
  const lines: string[] = [];
  const countryDone = new Set<string>();
  for (const ref of source.refs) {
    const d = JSON.parse(readFileSync(ref.file, 'utf8'));
    if (ref.kind === 'country') {
      if (countryDone.has(ref.file)) continue;
      countryDone.add(ref.file);
      const { arrivalCard, passportValidityMonths, onwardTicket, proofOfFunds, accommodationProof, customs, transit } = d;
      lines.push(`- ${ref.file} (country-level facts for ${ref.country}): ${JSON.stringify({ arrivalCard, passportValidityMonths, onwardTicket, proofOfFunds, accommodationProof, customs, transit })}`);
    } else {
      const m = /^visaPolicy\.(groups|special|concessions)\[id=(.+)\]$/.exec(ref.path);
      const obj = m
        ? d.visaPolicy[m[1]!].find((r: { id: string }) => r.id === m[2])
        : ref.path === 'returningResident'
          ? d.returningResident
          : d.visaPolicy.default;
      const { verified: _v, lastVerified: _l, ...rest } = obj;
      lines.push(`- ${ref.file} → ${ref.path}: ${JSON.stringify(rest)}`);
    }
  }
  return lines.join('\n');
}

function prBody(source: Source, excerpt: Excerpt, ai: AnalysisResult | null, edits: EditOutcome | null): string {
  const a = ai?.ok ? ai.analysis : null;
  const fence = (lines: string[], sign: string) => lines.slice(0, 40).map((l) => `${sign} ${l}`).join('\n');
  const parts = [
    `## What changed`,
    a ? a.summary : `_No AI summary: ${ai ? (ai as { reason: string }).reason : 'AI was switched off for this run.'}_ Please read the changed text below.`,
    a ? `\n**Confidence:** ${a.confidence}` : '',
    `\n**Source:** ${source.url}`,
    `**Used by:** ${usedBy(source)}`,
    '',
    `## Data that may be affected`,
    a && a.affectedFields.length
      ? a.affectedFields.map((f) => `- \`${f.file}\` → \`${f.path}\`: ${f.reason}`).join('\n')
      : source.refs.map((r) => `- \`${r.file}\` → \`${r.path}\``).join('\n'),
    '',
    `## Suggested data edit`,
  ];
  if (!a || !a.edits.length) {
    parts.push('No edit suggested. This pull request only updates the saved snapshot of the page.');
  } else if (edits?.checkError) {
    parts.push(
      'The suggested edits were **not applied** because the data checks failed with them:',
      '```', edits.checkError, '```',
      'Suggested edits (apply by hand if they are right):',
      ...a.edits.map((e) => `- \`${e.file}\` → \`${e.path}\`: ${e.op} \`${e.value}\` (${e.reason})`),
    );
  } else {
    parts.push(
      'Applied in this pull request (see "Files changed"). **Every edited rule is marked `"verified": false`** until you check it against the source:',
      ...(edits?.applied ?? []).map((e) => `- \`${e.file}\` → \`${e.path}\`: ${e.op} \`${e.value}\` (${e.reason})`),
    );
    if (edits?.rejected.length) {
      parts.push('', 'Not applied:', ...edits.rejected.map((r) => `- \`${r.edit.path}\`: ${r.why}`));
    }
  }
  if (a?.notesForReviewer) parts.push('', `**Notes:** ${a.notesForReviewer}`);
  parts.push(
    '',
    '## Text that changed on the page (trimmed)',
    '```diff',
    fence(excerpt.removed, '-'),
    fence(excerpt.added, '+'),
    '```',
    '',
    '## How to review',
    '1. Open the source link and read the relevant section yourself.',
    '2. Check the suggested edit in "Files changed". Fix anything wrong directly in this pull request.',
    '3. Merge when it is right (the site redeploys automatically). Mark rules verified separately, after you have checked them.',
    '4. If the change does not matter, merge anyway to save the new snapshot, or close the pull request.',
    '',
    `---\n_Opened by the daily source monitor (\`scripts/monitor.ts\`)${ai?.ok ? ` using ${ai.model}` : ''}. AI summaries can be wrong: always check the official page._`,
  );
  return parts.join('\n');
}

/* ---------- Main ---------- */
interface Change {
  source: Source;
  text: string;
  excerpt: Excerpt;
  ai: AnalysisResult | null;
}

async function main() {
  const sources = collectSources().filter((s) => !ONLY || s.url.includes(ONLY));
  log(`Checking ${sources.length} source page(s)${ONLY ? ` matching "${ONLY}"` : ''}. Mode: ${GITHUB ? 'GitHub' : SAVE ? 'local, saving snapshots' : 'local report only'}.`);
  if (GITHUB) {
    ensureLabels();
    sh('git', ['fetch', 'origin', 'main']);
  }

  const quiet: { source: Source; text: string; why: string }[] = []; // snapshots to save directly
  const changes: Change[] = [];
  const manual: ManualItem[] = [];
  const skipped: string[] = [];
  let aiCalls = 0;
  const tokens = { input: 0, output: 0, cacheRead: 0 };
  let lastHost = '';

  for (const source of sources) {
    const host = new URL(source.url).hostname;
    if (host === lastHost) await sleep(1500); // be polite to government servers
    lastHost = host;

    const page = await fetchPage(source.url);
    if (!page.ok) {
      log(`  ✕ ${source.url}: ${page.reason} (${page.detail})`);
      manual.push({ url: source.url, title: source.title, reason: page.reason, detail: page.detail, usedBy: usedBy(source), lastTried: today });
      continue;
    }
    const snap = readSnapshot(source.url);
    if (!snap) {
      log(`  + ${source.url}: first snapshot`);
      quiet.push({ source, text: page.text, why: 'first snapshot' });
      continue;
    }
    if (compareHash(page.text) === snap.hash) {
      log(`  = ${source.url}: unchanged`);
      continue;
    }
    const excerpt = changedExcerpt(snap.text, page.text);
    if (!excerpt.relevant) {
      log(`  ~ ${source.url}: changed, but not about entry rules (${excerpt.removed.length} lines out, ${excerpt.added.length} in)`);
      quiet.push({ source, text: page.text, why: 'minor change' });
      continue;
    }
    const branch = `monitor/${slugFor(source.url)}`;
    if (GITHUB && openPrFor(branch)) {
      log(`  ! ${source.url}: changed; a pull request for this page is already open, so it is skipped`);
      skipped.push(source.url);
      continue;
    }
    let ai: AnalysisResult | null = null;
    if (!NO_AI && aiCalls < MAX_AI) {
      aiCalls++;
      ai = await analyseChange({ source, excerpt, references: referencesFor(source), passportList, today });
      if (ai.ok) {
        tokens.input += ai.usage.input;
        tokens.output += ai.usage.output;
        tokens.cacheRead += ai.usage.cacheRead;
      }
    }
    if (ai?.ok && !ai.analysis.meaningful) {
      log(`  ~ ${source.url}: changed; Claude says it does not affect entry rules: ${ai.analysis.summary}`);
      quiet.push({ source, text: page.text, why: 'not meaningful (Claude)' });
      continue;
    }
    log(`  ★ ${source.url}: MEANINGFUL CHANGE`);
    if (ai?.ok) {
      log(`      ${ai.analysis.summary}`);
      for (const e of ai.analysis.edits) log(`      suggested: ${e.file} → ${e.path}: ${e.op} ${e.value}`);
    } else if (ai) log(`      (no AI summary: ${ai.reason})`);
    changes.push({ source, text: page.text, excerpt, ai });
  }

  /* 1. First snapshots and harmless changes: save (and in GitHub mode commit to main). */
  const quietPaths = SAVE ? quiet.flatMap((q) => writeSnapshot(q.source.url, q.text, today)) : [];
  if (GITHUB && quietPaths.length) {
    commitToMain(quietPaths, `Monitor: update ${quiet.length} source snapshot(s) [${today}]`);
    sh('git', ['fetch', 'origin', 'main']);
  }

  /* 2. One pull request per meaningful change. */
  const prs: string[] = [];
  if (GITHUB) {
    for (const c of changes) {
      const files = [...new Set(c.source.refs.map((r) => r.file))];
      const countries = usedBy(c.source);
      const state: { edits: EditOutcome | null } = { edits: null };
      const title = `Source changed: ${c.source.title}${countries ? ` (${countries})` : ''}`.slice(0, 120);
      const url = openPullRequest({
        branch: `monitor/${slugFor(c.source.url)}`,
        title,
        writeChanges: () => {
          const paths = writeSnapshot(c.source.url, c.text, today);
          if (c.ai?.ok && c.ai.analysis.edits.length) {
            state.edits = applyEdits(c.ai.analysis.edits, files);
            paths.push(...state.edits.files);
          }
          return paths;
        },
        body: () => prBody(c.source, c.excerpt, c.ai, state.edits),
      });
      prs.push(url);
      log(`  → pull request: ${url}`);
    }
  } else {
    for (const c of changes) {
      log(`\n----- Would open a pull request for ${c.source.url} -----\n${prBody(c.source, c.excerpt, c.ai, null)}\n`);
    }
  }

  /* 3. Pages that could not be read. */
  const issue = GITHUB ? updateManualIssue(manual) : null;

  /* Summary */
  const cost = MODEL === 'claude-opus-5-5' ? (tokens.input * 4 + tokens.output * 20 + tokens.cacheRead * 0.2) / 1e6 : null;
  const summary = [
    `### Source monitor, ${today}`,
    `- Pages checked: ${sources.length}`,
    `- First snapshots / harmless changes saved: ${quiet.length}${SAVE ? '' : ' (not saved: report-only mode)'}`,
    `- Meaningful changes: ${changes.length}${prs.length ? ` → ${prs.map((p) => `[PR](${p})`).join(', ')}` : ''}`,
    `- Already open, skipped: ${skipped.length}`,
    `- Could not read: ${manual.length}${issue ? ` → issue ${issue}` : ''}`,
    `- Claude calls: ${aiCalls}${aiCalls ? ` (${tokens.input} input, ${tokens.output} output, ${tokens.cacheRead} cached tokens${cost !== null ? `, about $${cost.toFixed(3)}` : ''})` : ''}`,
  ].join('\n');
  log(`\n${summary}`);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${summary}\n`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
