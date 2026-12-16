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
import { APPLY_ONLINE, STATUS_INFO } from '../src/lib/status.ts';
import { addDays, parseDay, toDay } from '../src/lib/dates.ts';
import { linkDomain, linkProblems } from '../src/lib/links.ts';
import { APP_STORE_URL, GOOGLE_PLAY_URL } from '../src/config.ts';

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
      kind: 'other-visa rule',
      label: `With ${[...new Set(r.acceptedDocuments.map((a) => a.issuer))].join('/')} ${[...new Set(r.acceptedDocuments.flatMap((a) => a.types))].join('/')}`,
      ...r,
      ...r.effect,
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
  // "Where do you live?" visa routes (Japan's eVISA) and customs notes with their own source.
  const rr = pol.residenceRoutes;
  if (rr) {
    const line = `residence routes ("Where do you live?"): ${rr.routes.length} routes + everyone else`;
    console.log(rr.verified ? green(`  ✓ ${line}`) : yellow(`  ⚠ ${line}`) + dim('  [residenceRoutes]'));
  }
  for (const c of dest.customs) {
    if (typeof c === 'string') continue;
    const line = `customs: ${c.text.slice(0, 70)}${c.text.length > 70 ? '…' : ''}`;
    console.log(c.verified ? green(`  ✓ ${line}`) : yellow(`  ⚠ ${line}`));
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
console.log(dim('For each card: open the official site, copy its exact wording into "officialWording", check the window'));
console.log(dim('(days or hours, anchor), answer includesArrivalDay / systemTimezone, then set the card\'s "verified".'));
let windowsToConfirm = 0;
const unknownArrivalDay: string[] = [];
const unknownSystemZone: string[] = [];
for (const dest of destinations) {
  const c = dest.arrivalCard;
  const w = c.window;
  const zones = [...new Set(dest.entryPoints.map((e) => e.timezone))];
  if (!c.officialUrl) {
    console.log(dim(`  • ${dest.name}: no arrival card in the data`));
    continue;
  }
  const what = !w
    ? 'no fixed window'
    : w.type === 'calendar_days'
      ? `${w.days} calendar day(s) before ${w.anchor} · includesArrivalDay ${w.includesArrivalDay} · systemTimezone ${w.systemTimezone}`
      : `${w.hours} exact hours before ${w.anchor}`;
  const todo = [c.officialWording ? '' : 'copy the official wording', c.verified ? '' : 'card not verified'].filter(Boolean);
  if (w?.type === 'calendar_days' && w.includesArrivalDay === null) {
    todo.push('does the arrival day count?');
    unknownArrivalDay.push(`${dest.name} · ${c.name}\n      ${c.officialUrl}\n      Wording: ${c.officialWording ? `"${c.officialWording}"` : '(not copied yet)'}`);
  }
  if (w?.type === 'calendar_days' && w.systemTimezone === null && zones.length > 1) {
    todo.push('which time zone does the system count days in?');
    unknownSystemZone.push(`${dest.name} · ${c.name} (zones: ${zones.join(', ')})\n      ${c.officialUrl}`);
  }
  if (todo.length) windowsToConfirm++;
  const line = `${dest.name} · ${c.name}: ${what}`;
  console.log(todo.length ? yellow(`  ⚠ ${line}`) + dim(`  [${todo.join(', ')}]`) : green(`  ✓ ${line}`));
  if (c.officialWording) console.log(dim(`      Official wording: "${c.officialWording}"`));
  console.log(dim(`      ${c.officialUrl} · entry points: ${dest.entryPoints.map((e) => `${e.iata} ${e.timezone}`).join(', ')}`));
}
console.log('');
console.log(bold(`ARRIVAL DAY NOT CONFIRMED (includesArrivalDay: null) — ${unknownArrivalDay.length}`));
console.log(dim('Until confirmed, the site uses the later opening date and shows "Opening date to be confirmed".'));
for (const u of unknownArrivalDay) console.log(`  • ${u}`);
console.log(bold(`SYSTEM TIME ZONE NOT CONFIRMED, COUNTRY HAS SEVERAL ZONES (systemTimezone: null) — ${unknownSystemZone.length}`));
console.log(dim('Until confirmed, the site uses the latest opening across the zones and shows "Exact opening time to be confirmed".'));
for (const u of unknownSystemZone) console.log(`  • ${u}`);

/* ---------- Special rules for other visas / residence ("concessions" in the data) ---------- */
console.log('');
console.log(bold('OTHER VISAS AND RESIDENCE: SPECIAL RULES TO CONFIRM'));
console.log(dim('Each rule: who it applies to, which documents count, its effect and conditions, the source, and passports'));
console.log(dim('still in its needsCheck (never applied until you move them into appliesTo). Only you set "verified".'));
for (const dest of destinations) {
  for (const c of dest.visaPolicy.concessions ?? []) {
    const head = `${dest.name} · ${c.id}: ${STATUS_INFO[c.effect.status].label}${c.effect.maxStayDays ? `, ${c.effect.maxStayDays} days` : ''}`;
    console.log(c.verified ? green(`  ✓ ${head}  [verified ${c.lastVerified}]`) : yellow(`  ⚠ ${head}  [not verified]`));
    console.log(`      applies to: ${c.appliesTo.length ? c.appliesTo.map((id) => nameOf.get(id) ?? id).join(', ') : dim('nobody yet')}`);
    if (c.needsCheck.length) console.log(yellow(`      needsCheck: ${c.needsCheck.map((id) => `${nameOf.get(id) ?? id} (${id})`).join(', ')}`));
    console.log(`      documents: ${c.acceptedDocuments.map((a) => `${a.issuer} ${a.types.join('/')}${a.minValidityDays ? ` (valid ${a.minValidityDays}+ days)` : ''}`).join('; ')}`);
    console.log(`      conditions: ${c.conditions.join(' | ')}`);
    console.log(dim(`      source: ${c.sourceUrl}`));
  }
}

/* ---------- Official arrival-card apps (shown with their own "Not yet verified" badge) ---------- */
console.log('');
console.log(bold('OFFICIAL ARRIVAL-CARD APPS'));
console.log(dim('Check that the government page still names the app and links to these exact store pages, then set verified + lastVerified.'));
for (const dest of destinations) {
  const app = dest.arrivalCard.officialApp;
  if (!app) continue;
  console.log(`  ${app.verified ? 'verified ' + app.lastVerified : 'NOT VERIFIED'} · ${dest.name}: ${app.name}`);
  console.log(dim(`      named on: ${app.sourceUrl}`));
  if (app.appStoreUrl) console.log(dim(`      App Store: ${app.appStoreUrl}`));
  if (app.googlePlayUrl) console.log(dim(`      Google Play: ${app.googlePlayUrl}`));
}

/* ---------- Notes without a source (hidden on the site) ---------- */
console.log('');
console.log(bold('NOTES HIDDEN ON THE SITE (no notesSourceUrl)'));
console.log(dim('Notes only show when they have their own official source. Add "notesSourceUrl" once checked, or delete the note.'));
let hiddenNotes = 0;
for (const dest of destinations) {
  const pol = dest.visaPolicy;
  const items: [string, { notes: string; notesSourceUrl?: string }][] = [
    ...pol.special.map((r) => [`special ${r.id}`, r] as [string, typeof r]),
    ...pol.groups.map((r) => [`group ${r.id}`, r] as [string, typeof r]),
    ['default', pol.default],
    ...(pol.concessions ?? []).map((r) => [`other-visa rule ${r.id}`, r] as [string, typeof r]),
    ['arrival card', dest.arrivalCard],
  ];
  for (const [where, x] of items) {
    if (x.notes && !x.notesSourceUrl) {
      hiddenNotes++;
      console.log(yellow(`  • ${dest.name} · ${where}: `) + dim(x.notes.slice(0, 140) + (x.notes.length > 140 ? '…' : '')));
    }
  }
}

/* ---------- Application pages ("Apply on <site>" buttons) ---------- */
console.log('');
console.log(bold('APPLICATION PAGES (eVisa, online permit, e-VoA)'));
console.log(dim('"applyUrl" = the official page where travellers apply. The button only shows when it is set.'));
console.log(dim('Confirm each one is the real application page; add the missing ones (government sites only).'));
let applyMissing = 0;
for (const dest of destinations) {
  const pol = dest.visaPolicy;
  const rules = [
    ...pol.special,
    ...pol.groups,
    { id: 'default', label: 'everyone else', ...pol.default },
    ...(pol.concessions ?? []).map((c) => ({ label: c.id, ...c, ...c.effect })),
  ];
  for (const r of rules.filter((r) => APPLY_ONLINE.includes(r.status))) {
    const line = `${dest.name} · ${r.label} (${STATUS_INFO[r.status].label})`;
    if (r.applyUrl) console.log(`  • ${line}: ${r.applyUrl}` + (r.verified ? '' : yellow('  [not verified]')));
    else {
      applyMissing++;
      console.log(yellow(`  ⚠ ${line}: no applyUrl yet`) + dim(`  [source: ${r.sourceUrl}]`));
    }
  }
}

/* ---------- Every outside link on the site ---------- */
// Collected from the data the pages are built from. Confirm each goes straight to the right page.
const outside = new Map<string, string[]>();
const use = (url: string | null | undefined, where: string) => {
  if (!url) return;
  outside.set(url, [...(outside.get(url) ?? []), where]);
};
for (const dest of destinations) {
  const pol = dest.visaPolicy;
  use(dest.arrivalCard.officialUrl, `${dest.name}: arrival card button`);
  const app = dest.arrivalCard.officialApp;
  use(app?.sourceUrl, `${dest.name}: official app source (${app?.name})`);
  use(app?.appStoreUrl, `${dest.name}: App Store button (${app?.name})`);
  use(app?.googlePlayUrl, `${dest.name}: Google Play button (${app?.name})`);
  for (const r of [...pol.special, ...pol.groups]) {
    use(r.sourceUrl, `${dest.name}: rule "${r.label}"`);
    use(r.applyUrl, `${dest.name}: "Apply on" button, rule "${r.label}"`);
  }
  use(pol.default.sourceUrl, `${dest.name}: rule "everyone else"`);
  use(pol.default.applyUrl, `${dest.name}: "Apply on" button, rule "everyone else"`);
  for (const r of pol.concessions ?? []) {
    use(r.sourceUrl, `${dest.name}: concession ${r.id}`);
    use(r.applyUrl, `${dest.name}: "Apply on" button, concession ${r.id}`);
  }
  use(dest.returningResident.sourceUrl, `${dest.name}: returning residents`);
  for (const src of dest.sources) use(src.url, `${dest.name}: source "${src.title}"`);
}
for (const c of data.ruleChanges) use(c.sourceUrl, `rule change ${c.id}`);
use(APP_STORE_URL, 'App Store button');
use(GOOGLE_PLAY_URL, 'Google Play button');

console.log('');
console.log(bold(`OUTSIDE LINKS (${outside.size} different URLs)`));
console.log(dim('Each must be a full https URL straight to the page: no redirects, shorteners or tracking.'));
console.log(dim('The site shows the domain in the link text and opens it in a new tab.'));
let linkIssues = 0;
const sortedLinks = [...outside.entries()].sort((a, b) => linkDomain(a[0]).localeCompare(linkDomain(b[0])) || a[0].localeCompare(b[0]));
for (const [url, wheres] of sortedLinks) {
  const problems = linkProblems(url);
  if (!isOfficialGovUrl(url)) problems.push('not a recognised government domain');
  if (ping) {
    const r = await checkDirect(url);
    if (!r.ok) problems.push(r.note);
  }
  if (problems.length) linkIssues++;
  console.log(problems.length ? yellow(`  ⚠ ${url}`) + red(`  [${problems.join('; ')}]`) : `  • ${url}`);
  const uniq = [...new Set(wheres)];
  console.log(dim(`      used by: ${uniq.slice(0, 4).join(' · ')}${uniq.length > 4 ? ` · +${uniq.length - 4} more` : ''}`));
}

/* ---------- Summary ---------- */
console.log('');
console.log(bold('SUMMARY'));
console.log(`  Rule lists verified:        ${verifiedLists} / ${totalLists}`);
console.log(`  Countries verified:         ${destinations.length - unverifiedCountries} / ${destinations.length}`);
console.log(`  needsCheck entries:         ${totalNeedsCheck} (passport × destination pairs not yet placed)`);
console.log(`  Source links to confirm:    ${toConfirm.length}`);
console.log(`  Arrival-card windows to confirm: ${windowsToConfirm}`);
console.log(`  Rules missing an applyUrl:  ${applyMissing}`);
console.log(`  Notes hidden (no source):   ${hiddenNotes}`);
console.log(`  Outside links:              ${outside.size} (${linkIssues} with something to check)`);
if (ping) console.log(`  Links loading OK:           ${results.filter((r) => r.ok).length} / ${results.length}`);
console.log(`  Temporary rules ending ≤60 days: ${endingSoon.length ? '' : 'none'}`);
for (const e of endingSoon) console.log(`    ⏰ ${e}`);
if (!ping) console.log(dim('\n  Tip: "npm run check-data -- --ping" tests every link; "-- --short" hides needsCheck lists.'));

/** Like checkLink, but reports a redirect instead of following it (links should go straight to the page). */
async function checkDirect(url: string): Promise<{ ok: boolean; note: string }> {
  try {
    const res = await fetch(url, {
      redirect: 'manual',
      signal: AbortSignal.timeout(15_000),
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; EntryReadyLinkCheck/1.0)' },
    });
    if (res.status >= 300 && res.status < 400) return { ok: false, note: `redirects to ${res.headers.get('location') ?? '?'}: use the final address` };
    return { ok: res.ok, note: res.ok ? `${res.status} OK` : `HTTP ${res.status}, check in your browser` };
  } catch (err) {
    return { ok: false, note: `could not load (${(err as Error).name}), check in your browser` };
  }
}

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
