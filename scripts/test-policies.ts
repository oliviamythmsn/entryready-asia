/**
 * npm test
 *
 * Checks the visa policy data and lookup:
 *  1. every passport resolves to exactly ONE result at every destination
 *     (at most one matching group; special rules, groups, default never conflict silently)
 *  2. special travel documents always get "check with embassy"; citizens get "citizen"
 *  3. the duplicate check really catches a passport placed in two groups
 * Then prints a summary table: destination × number of passports per status.
 * Exit code 1 if any check fails.
 */
import { loadData, todayIso } from '../src/data/load.ts';
import { groupMembership, listIncludes, resolveRule } from '../src/lib/policy.ts';
import type { Destination } from '../src/data/schema.ts';

const { passports, destinations } = loadData();
const today = todayIso();
const failures: string[] = [];
const fail = (msg: string) => failures.push(msg);

const COLUMNS = ['visa_free', 'evisa', 'visa_on_arrival', 'online_permit', 'visa_required', 'special', 'embassy', 'needsCheck'] as const;
type Row = Record<(typeof COLUMNS)[number], number>;
const table: [string, Row][] = [];

for (const dest of destinations) {
  const row: Row = { visa_free: 0, evisa: 0, visa_on_arrival: 0, online_permit: 0, visa_required: 0, special: 0, embassy: 0, needsCheck: 0 };
  const membership = groupMembership(dest, passports);

  for (const p of passports) {
    // 1. exactly one result: at most one group may match, and the lookup must agree with it.
    const groups = membership.get(p.id) ?? [];
    if (groups.length > 1) fail(`${dest.id}: ${p.id} matches ${groups.length} groups (${groups.join(', ')})`);
    const specials = dest.visaPolicy.special.filter((s) => listIncludes(s.passports, p));
    const r1 = resolveRule(dest, p, today);
    const r2 = resolveRule(dest, p, today);
    if (JSON.stringify(r1) !== JSON.stringify(r2)) fail(`${dest.id}: ${p.id} gives different answers on repeat`);

    let expected: string;
    if (p.kind === 'special_document') expected = 'document';
    else if (specials.some((s) => !s.expiresOn || s.expiresOn >= today)) expected = 'special';
    else if (groups.length) expected = 'group';
    else expected = 'default';
    if (r1.matched.kind !== expected) fail(`${dest.id}: ${p.id} resolved via ${r1.matched.kind}, expected ${expected}`);

    // 2. documents and citizens
    if (p.kind === 'special_document' && r1.status !== 'check_with_embassy') fail(`${dest.id}: document ${p.id} is not "check with embassy"`);
    if (r1.status === 'citizen' && r1.matched.kind !== 'special') fail(`${dest.id}: ${p.id} is "citizen" outside a special rule`);
    if (r1.needsCheck && r1.matched.kind !== 'default') fail(`${dest.id}: needsCheck passport ${p.id} is also in a list`);

    // count for the table
    if (r1.matched.kind === 'document') row.embassy++;
    else if (r1.matched.kind === 'special') row.special++;
    else if (r1.status === 'visa_free') row.visa_free++;
    else if (r1.status === 'evisa') row.evisa++;
    else if (r1.status === 'visa_on_arrival') row.visa_on_arrival++;
    else if (r1.status === 'online_permit') row.online_permit++;
    else row.visa_required++;
    if (r1.needsCheck) row.needsCheck++;
  }
  // own citizens
  const citizens = dest.visaPolicy.special.filter((s) => s.status === 'citizen');
  if (citizens.length !== 1) fail(`${dest.id}: expected exactly one "citizen" special rule, found ${citizens.length}`);
  table.push([dest.name, row]);
}

// 3. The duplicate check must catch a passport placed in two groups.
const sample = destinations.find((d) => d.visaPolicy.groups.length > 0)!;
const broken: Destination = structuredClone(sample);
const firstMember = broken.visaPolicy.groups[0]!.passports[0]!;
broken.visaPolicy.groups.push({ ...broken.visaPolicy.groups[0]!, id: 'duplicate-test', passports: [firstMember] });
const dupFound = [...groupMembership(broken, passports).values()].some((g) => g.length > 1);
if (!dupFound) fail('the duplicate-group check did not catch a passport listed twice');

// ---------- Output ----------
const head = ['Destination', 'Visa-free', 'eVisa', 'VoA', 'Permit', 'Visa req.', 'Special', 'Embassy', '(of which needsCheck)'];
const rows = table.map(([name, r]) => [name, ...COLUMNS.map((c) => String(r[c]))]);
const widths = head.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i]!.length)));
const line = (cells: string[]) => cells.map((c, i) => (i === 0 ? c.padEnd(widths[i]!) : c.padStart(widths[i]!))).join('  ');
console.log(`\nEvery passport (${passports.length}) at every destination (${destinations.length}):\n`);
console.log(line(head));
console.log(widths.map((w) => '─'.repeat(w)).join('  '));
for (const r of rows) console.log(line(r));
console.log('\n"Special" = own citizens and one-off arrangements. "Embassy" = refugee/stateless/UN documents.');
console.log('"needsCheck" passports are counted under the default rule (usually "Visa req.") until you confirm them.\n');

if (failures.length) {
  console.error(`✕ ${failures.length} check(s) failed:\n  • ${failures.slice(0, 40).join('\n  • ')}`);
  process.exit(1);
}
console.log(`✓ All checks passed: ${passports.length * destinations.length} passport × destination pairs each resolve to exactly one rule; duplicate check works.`);
