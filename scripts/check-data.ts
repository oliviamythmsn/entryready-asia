/**
 * npm run check-data
 *
 * Your verification to-do list. For each destination:
 *   - number of rule lists (groups + special rules + default + concessions) and how many are verified
 *   - every "needsCheck" passport (we don't know which list it belongs on)
 *   - every source link still to confirm
 *   - temporary rules ending within 60 days (or already ended)
 * Then all source links, and a summary.
 *
 * Optional: npm run check-data -- --ping   also visits every link and reports any that fail to load.
 * Optional: npm run check-data -- --short  hides the long needsCheck lists.
 *
 * Exit code is 1 if the data is invalid, so this can run in GitHub Actions later.
 */
import { readFileSync } from 'node:fs';
import { loadData, todayIso } from '../src/data/load.ts';
import { isOfficialGovUrl } from '../src/data/schema.ts';
import { STATUS_INFO } from '../src/lib/status.ts';
import { addDays, parseDay, toDay } from '../src/lib/dates.ts';
import { windowLabel } from '../src/lib/arrival-window.ts';

const ping = process.argv.includes('--ping');
const short = process.argv.includes('--short');

// Simple terminal colours (ignored if the terminal doesn't support them).
const bold = (s: string) => `\x1b[1m${s}\x1b[0m`;
const yellow = (s: string) => `\x1b[33m${s}\x1b[0m`;
const green = (s: string) => `\x1b[32m${s}\x1b[0m`;
const red = (s: string) => `\x1b[31m${s}\x1b[0m`;
const dim = (s: string) => `\x1b[2m${s}\x1b[0m`;

let data;
try {
  data = loadData();
} catch (err) {
  console.error(red((err as Error).message));
  process.exit(1);
}
const { passports, destinations } = data;
const nameOf = new Map(passports.map((p) => [p.id, p.name]));
const today = todayIso();
const soon = toDay(addDays(parseDay(today)!, 60));

console.log(green(`✓ Data is valid: ${passports.length} passports, ${destinations.length} destinations.\n`));
console.log(bold('PER DESTINATION'));
console.log(dim('When a list is correct: set "verified": true and "lastVerified": "YYYY-MM-DD" on it.\n'));

let totalLists = 0;
let verifiedLists = 0;
let totalNeedsCheck = 0;
let unverifiedCountries = 0;
const endingSoon: string[] = [];
const toConfirm: { dest: string; title: string; url: string }[] = [];

for (const dest of destinations) {
  const pol = dest.visaPolicy;
  const lists = [
    ...pol.special.map((r) => ({ kind: 'special', ...r })),
    ...pol.groups.map((r) => ({ kind: 'group', ...r })),
    { kind: 'default', id: 'default', label: 'Everyone else', ...pol.default },
    ...(pol.concessions ?? []).map((r) => ({
      kind: 'concession',
      label: `With ${[...new Set(r.acceptedDocuments.map((a) => a.issuer))].join('/')} ${[...new Set(r.acceptedDocuments.flatMap((a) => a.types))].join('/')}`,
      ...r,
    })),
    {
      kind: 'resident',
      id: 'returningResident',
      label: 'Returning residents',
      status: 'citizen' as const,
      maxStayDays: null,
      expiresOn: null,
      ...dest.returningResident,
    },
  ];
  const verified = lists.filter((l) => l.verified).length;
  totalLists += lists.length;
  verifiedLists += verified;
  totalNeedsCheck += dest.needsCheck.length;

  console.log(
    bold(dest.name) +
      dim(`  (data/destinations/${dest.id}.json)`) +
      `  ${pol.groups.length} groups, ${pol.special.length} special, ${(pol.concessions ?? []).length} concessions + default · ` +
      (verified === lists.length ? green(`${verified}/${lists.length} verified`) : yellow(`${verified}/${lists.length} verified`)),
  );
  if (dest.lastVerified === null) {
    unverifiedCountries++;
    console.log(yellow('  ⚠ Country info') + ' (arrival card, validity, onward ticket, proof, customs, transit): not verified');
  }
  for (const l of lists) {
    const count = 'passports' in l ? ` · ${l.passports.length} ${l.passports.length === 1 ? 'entry' : 'entries'}` : '';
    const line =
      l.kind === 'resident'
        ? `resident: ${l.label} → re-entry and arrival-card rules for residents`
        : `${l.kind}: ${l.label} → ${STATUS_INFO[l.status].label}, ${l.maxStayDays ?? '–'} days${count}`;
    console.log(l.verified ? green(`  ✓ ${line}`) : yellow(`  ⚠ ${line}`) + dim(`  [${l.id}]`));
    if (l.expiresOn) {
      const msg = `${dest.name} · ${l.label}: ends ${l.expiresOn}`;
      if (l.expiresOn < today) {
        console.log(red(`      ✕ ENDED on ${l.expiresOn} (the site no longer applies it)`));
        endingSoon.push(red(`${msg} (already ended)`));
      } else if (l.expiresOn <= soon) {
        console.log(red(`      ⏰ ends on ${l.expiresOn} (within 60 days)`));
        endingSoon.push(msg);
      }
    }
  }
  if (dest.needsCheck.length) {
    console.log(yellow(`  ? needsCheck: ${dest.needsCheck.length} passports not yet placed in a list`));
    if (!short) console.log(dim(`    ${dest.needsCheck.map((id) => `${nameOf.get(id)} (${id})`).join(', ')}`));
  }
  for (const s of dest.sources.filter((s) => s.toConfirm)) {
    toConfirm.push({ dest: dest.name, title: s.title, url: s.url });
  }
  console.log('');
}

/* ---------- Sources to confirm ---------- */
console.log(bold(`SOURCE LINKS TO CONFIRM (${toConfirm.length})`));
console.log(dim('These were starting points. Open each one, confirm it is the right official page, then remove "toConfirm".'));
const results: { ok: boolean }[] = [];
for (const s of toConfirm) {
  let note = isOfficialGovUrl(s.url) ? '' : yellow(' [not a recognised government domain]');
  if (ping) {
    const r = await checkLink(s.url);
    results.push(r);
    note += r.ok ? green(` [${r.note}]`) : red(` [${r.note}]`);
  }
  console.log(`  • ${s.dest}: ${s.title}\n    ${s.url}${note}`);
}

/* ---------- Arrival-card filing windows ---------- */
// Each window was converted from older wording and must be checked against the official site.
console.log('');
console.log(bold('ARRIVAL-CARD WINDOWS TO CONFIRM'));
console.log(dim('For each card: open the official site, copy its exact wording into "officialWording", check the'));
console.log(dim('numbers match it (opensHoursBefore, anchor, windowType, timezone), then mark the country verified.'));
let windowsToConfirm = 0;
for (const dest of destinations) {
  const c = dest.arrivalCard;
  if (!c.officialUrl) {
    console.log(dim(`  • ${dest.name}: no arrival card in the data (timezone ${c.timezone})`));
    continue;
  }
  const what = c.opensHoursBefore === null ? 'no fixed window' : `${windowLabel(c)} · ${c.windowType}`;
  const todo = [
    c.officialWording ? '' : 'copy the official wording',
    dest.lastVerified ? '' : 'not verified',
  ].filter(Boolean);
  if (todo.length) windowsToConfirm++;
  const line = `${dest.name} · ${c.name}: ${what} · anchor ${c.anchor} · ${c.timezone}`;
  console.log(todo.length ? yellow(`  ⚠ ${line}`) + dim(`  [${todo.join(', ')}]`) : green(`  ✓ ${line}`));
  if (c.officialWording) console.log(dim(`      Official wording: "${c.officialWording}"`));
  console.log(dim(`      ${c.officialUrl}`));
}

/* ---------- Rule changes and traveller reports ---------- */
const allReports = (JSON.parse(readFileSync('data/reports.json', 'utf8')).reports ?? []) as { id: string; text: string; place: string; approved: boolean }[];
const isSample = (...texts: string[]) => texts.some((t) => /\bSAMPLE\b/.test(t));
console.log('');
console.log(bold(`RULE CHANGES (data/changes.json): ${data.ruleChanges.length}`));
for (const c of data.ruleChanges) {
  const flags = [c.verified ? green('verified') : yellow('not verified'), isSample(c.title, c.detail) ? red('SAMPLE: replace or delete') : ''].filter(Boolean);
  console.log(`  • ${c.date} ${c.country}: ${c.title}  [${flags.join(', ')}]`);
}
console.log(bold(`TRAVELLER REPORTS (data/reports.json): ${allReports.length} (${allReports.filter((r) => r.approved).length} approved and shown)`));
for (const r of allReports) {
  const flags = [r.approved ? green('approved, shown') : yellow('waiting, NOT shown'), isSample(r.text, r.place) ? red('SAMPLE: replace or delete') : ''].filter(Boolean);
  console.log(`  • ${r.id}  [${flags.join(', ')}]`);
}

/* ---------- Summary ---------- */
console.log('');
console.log(bold('SUMMARY'));
console.log(`  Rule lists verified:        ${verifiedLists} / ${totalLists}`);
console.log(`  Countries verified:         ${destinations.length - unverifiedCountries} / ${destinations.length}`);
console.log(`  needsCheck entries:         ${totalNeedsCheck} (passport × destination pairs not yet placed)`);
console.log(`  Source links to confirm:    ${toConfirm.length}`);
console.log(`  Arrival-card windows to confirm: ${windowsToConfirm}`);
if (ping) console.log(`  Links loading OK:           ${results.filter((r) => r.ok).length} / ${results.length}`);
console.log(`  Temporary rules ending ≤60 days: ${endingSoon.length ? '' : 'none'}`);
for (const e of endingSoon) console.log(`    ⏰ ${e}`);
if (!ping) console.log(dim('\n  Tip: "npm run check-data -- --ping" tests every link; "-- --short" hides needsCheck lists.'));

/** Visits a link and reports whether it loads. Some government sites block automated
 *  visits, so a failure here means "open it in your browser to check", not "definitely broken". */
async function checkLink(url: string): Promise<{ ok: boolean; note: string }> {
  try {
    const res = await fetch(url, {
      redirect: 'follow',
      signal: AbortSignal.timeout(15_000),
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; EntryReadyLinkCheck/1.0)' },
    });
    return { ok: res.ok, note: res.ok ? `${res.status} OK` : `HTTP ${res.status}, check in your browser` };
  } catch (err) {
    return { ok: false, note: `could not load (${(err as Error).name}), check in your browser` };
  }
}
