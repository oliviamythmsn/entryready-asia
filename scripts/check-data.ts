/**
 * npm run check-data
 *
 * Your verification to-do list:
 *   1. Checks all data files (same checks as the build).
 *   2. Lists every rule and country that is NOT yet verified, with its source link.
 *   3. Lists every source link, and flags any that are not government websites.
 *
 * Optional: npm run check-data -- --ping
 *   Also visits every link and reports any that fail to load (moved pages, typos).
 *
 * Exit code is 1 if the data is invalid, so this can run in GitHub Actions later.
 */
import { loadData } from '../src/data/load.ts';
import { isOfficialGovUrl } from '../src/data/schema.ts';
import { STATUS_INFO } from '../src/lib/status.ts';

const ping = process.argv.includes('--ping');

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
console.log(green(`✓ Data is valid: ${passports.length} passports, ${destinations.length} destinations.\n`));

/* ---------- 1. Unverified items ---------- */
let unverifiedRules = 0;
let totalRules = 0;
let unverifiedCountries = 0;

console.log(bold('UNVERIFIED ITEMS (check each one against the official source)'));
console.log(dim('When a rule is correct: set "verified": true and "lastVerified": "YYYY-MM-DD" in its JSON file.\n'));

for (const dest of destinations) {
  console.log(bold(`${dest.name}`) + dim(`  (data/destinations/${dest.id}.json)`));
  if (dest.lastVerified === null) {
    unverifiedCountries++;
    console.log(
      yellow('  ⚠ Country info') +
        ' (arrival card, passport validity, onward ticket, proof, customs, transit): not verified',
    );
    console.log(dim('    Check against the sources listed below, then set the top-level "lastVerified".'));
  } else {
    console.log(green(`  ✓ Country info verified ${dest.lastVerified}`));
  }
  for (const p of passports) {
    const rule = dest.rules[p.id]!;
    totalRules++;
    const label = `${p.name}: ${STATUS_INFO[rule.status].label}, ${rule.maxStayDays === null ? 'stay depends on visa' : `${rule.maxStayDays} days`}`;
    if (rule.verified) {
      console.log(green(`  ✓ ${label}`) + dim(` (verified ${rule.lastVerified})`));
    } else {
      unverifiedRules++;
      console.log(yellow(`  ⚠ ${label}`) + `  → rules.${p.id}`);
      console.log(dim(`    Source: ${rule.sourceUrl}`));
    }
  }
  console.log('');
}

/* ---------- 2. All source links ---------- */
const links = new Map<string, string[]>(); // url -> where it is used
const addLink = (url: string, where: string) => links.set(url, [...(links.get(url) ?? []), where]);
for (const dest of destinations) {
  dest.sources.forEach((s) => addLink(s.url, `${dest.id}: ${s.title}`));
  if (dest.arrivalCard.officialUrl) addLink(dest.arrivalCard.officialUrl, `${dest.id}: arrival card`);
  for (const [pid, rule] of Object.entries(dest.rules)) addLink(rule.sourceUrl, `${dest.id}: rules.${pid}`);
}

console.log(bold(`ALL SOURCE LINKS (${links.size})`));
const results: { url: string; ok: boolean; note: string }[] = [];
for (const [url, usedIn] of links) {
  const gov = isOfficialGovUrl(url);
  let note = gov ? '' : yellow(' [not a recognised government domain: double-check it is official]');
  if (ping) {
    const r = await checkLink(url);
    results.push({ url, ...r });
    note += r.ok ? green(` [${r.note}]`) : red(` [${r.note}]`);
  }
  console.log(`  • ${url}${note}`);
  console.log(dim(`      used by: ${[...new Set(usedIn)].join('; ')}`));
}

/* ---------- 3. Summary ---------- */
console.log('');
console.log(bold('SUMMARY'));
console.log(`  Visa rules verified:   ${totalRules - unverifiedRules} / ${totalRules}`);
console.log(`  Countries verified:    ${destinations.length - unverifiedCountries} / ${destinations.length}`);
if (ping) {
  const broken = results.filter((r) => !r.ok);
  console.log(`  Links loading OK:      ${results.length - broken.length} / ${results.length}`);
}
if (!ping) console.log(dim('\n  Tip: run "npm run check-data -- --ping" to also test that every link loads.'));
if (unverifiedRules + unverifiedCountries > 0) {
  console.log(yellow(`\n  ${unverifiedRules + unverifiedCountries} item(s) still need verification before launch.`));
}

/** Visits a link and reports whether it loads. Some government sites block automated
 *  visits, so a failure here means "open it in your browser to check", not "definitely broken". */
async function checkLink(url: string): Promise<{ ok: boolean; note: string }> {
  try {
    const res = await fetch(url, {
      method: 'GET',
      redirect: 'follow',
      signal: AbortSignal.timeout(15_000),
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; EntryReadyLinkCheck/1.0)' },
    });
    return { ok: res.ok, note: res.ok ? `${res.status} OK` : `HTTP ${res.status}, check in your browser` };
  } catch (err) {
    return { ok: false, note: `could not load (${(err as Error).name}), check in your browser` };
  }
}
