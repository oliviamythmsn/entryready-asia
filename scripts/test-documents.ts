/**
 * Tests for "Other visas and residence" (src/lib/documents.ts: getResult and friends) and the
 * checklist that uses it. Part of `npm test`. Uses the real data files, plus modified copies
 * for cases the data doesn't have. Ends with a before/after table for an Indian passport.
 */
import { loadData } from '../src/data/load.ts';
import { buildClientData, namesFrom, schengenFrom } from '../src/data/planner-data.ts';
import {
  calloutText,
  documentChanges,
  getResult,
  relevantIssuers,
  resultText,
  specialRuleIssuers,
  type TravelDocument,
} from '../src/lib/documents.ts';
import { buildChecklist } from '../src/lib/checklist.ts';
import { parseDay } from '../src/lib/dates.ts';

const data = buildClientData(loadData());
const names = namesFrom(data.passports);
const schengen = schengenFrom(data.passports);
const P = (id: string) => data.passports.find((p) => p.id === id)!;
const D = (id: string) => data.destinations[id]!;
const today = '2026-11-28';
const arrival = '2027-03-01';
const ctx = { today, names, schengen };
const doc = (issuer: string, type: TravelDocument['type'], validUntil: string): TravelDocument => ({ id: issuer + type + validUntil, issuer, type, validUntil });
const result = (dest: string | ReturnType<typeof D>, passport: string, documents: TravelDocument[], arr: string | null = arrival) =>
  getResult(P(passport), typeof dest === 'string' ? D(dest) : dest, documents, arr, ctx);

let failed = 0;
const check = (name: string, ok: boolean, extra: unknown = '') => {
  console.log(`${ok ? '✓' : '✕'} ${name}${!ok && extra ? `\n    ${JSON.stringify(extra)}` : ''}`);
  if (!ok) failed++;
};
const usVisa = doc('us', 'visa', '2028-01-01');

/* ---------- getResult: a document changes the result ---------- */
const tw = result('taiwan', 'in', [usVisa]);
check('Taiwan, Indian passport alone: visa required', tw.baseResult.status === 'visa_required', tw.baseResult.status);
check('…with a valid US visa: online permit, 30 days', tw.finalResult?.status === 'online_permit' && tw.finalResult.maxStayDays === 30, tw.finalResult);
check('…names the document that changed it', tw.changedBy?.label === 'US visa' && tw.changedBy.kind === 'special_rule', tw.changedBy);
check('…lists the conditions', (tw.changedBy?.conditions.length ?? 0) > 0);
check('…stays unverified', tw.finalResult?.verified === false);
const ph = result('philippines', 'in', [usVisa]);
check('Philippines: a longer stay counts as a change (14 → 30 days visa-free)', ph.baseResult.maxStayDays === 14 && ph.finalResult?.maxStayDays === 30, [ph.baseResult.maxStayDays, ph.finalResult?.maxStayDays]);
check('a German visa counts as a Schengen document', result('taiwan', 'in', [doc('de', 'visa', '2028-01-01')]).changedBy?.label === 'Germany visa');
check('without an arrival date, today is used', Boolean(result('taiwan', 'in', [doc('us', 'visa', '2026-12-01')], null).changedBy));

/* ---------- getResult: reasons a document did NOT apply ---------- */
const wrongIssuer = result('japan', 'in', [doc('gb', 'residence', '2030-01-01')]);
check('wrong issuer: one plain line', wrongIssuer.notApplied[0]?.code === 'wrong_issuer' && wrongIssuer.notApplied[0].reason === "Your UK residence card doesn't change entry rules for Japan.", wrongIssuer.notApplied);
const wrongType = result('singapore', 'in', [doc('us', 'residence', '2030-01-01')]);
check('wrong type: Singapore transit rule needs a visa, not a residence card', !wrongType.changedBy && wrongType.notApplied[0]?.code === 'wrong_type', wrongType.notApplied);
const expired = result('taiwan', 'in', [doc('us', 'visa', '2027-02-01')]);
check('expired before arrival', !expired.changedBy && expired.notApplied[0]?.code === 'expired' && /^Your US visa expires before you arrive/.test(expired.notApplied[0].reason) && /this rule won't apply/.test(expired.notApplied[0].reason), expired.notApplied);
const strict = structuredClone(D('taiwan'));
strict.visaPolicy.concessions![0]!.acceptedDocuments[0]!.minValidityDays = 180;
const short = result(strict, 'in', [doc('us', 'visa', '2027-04-01')]);
check('below minValidityDays', !short.changedBy && short.notApplied[0]?.code === 'too_short' && /180 days after you arrive/.test(short.notApplied[0].reason), short.notApplied);
const same = structuredClone(D('philippines'));
same.visaPolicy.concessions![0]!.effect.maxStayDays = 14;
const notNeeded = result(same, 'in', [usVisa]);
check('not needed when the passport already gets as much', !notNeeded.changedBy && notNeeded.notApplied[0]?.code === 'not_needed', notNeeded.notApplied);
check('special rule does not apply to other passports', !result('philippines', 'gb', [usVisa]).changedBy);
check('a draft rule whose passports are all in needsCheck is never applied (South Korea transit)', !result('south-korea', 'in', [usVisa]).changedBy);
const two = result('taiwan', 'in', [usVisa, doc('gb', 'visa', '2028-01-01')]);
check('two qualifying documents: one is used, the other is not reported as a problem', Boolean(two.changedBy) && two.notApplied.length === 0, two.notApplied);

/* ---------- Returning residents ---------- */
const resident = result('japan', 'gb', [doc('jp', 'permanent_residence', '2030-01-01')]);
check('residence card from the destination → returning resident (finalResult null)', resident.changedBy?.kind === 'resident' && resident.finalResult === null && resident.resident!.rule.verified === false);
const oldCard = result('japan', 'in', [doc('jp', 'residence', '2027-01-01')]);
check('expired residence card → tourist rules, with the reason', !oldCard.resident && oldCard.notApplied[0]?.code === 'expired', oldCard.notApplied);
check("citizens don't get resident rules", !result('japan', 'jp', [doc('jp', 'permanent_residence', '2030-01-01')]).resident);
check('a visa from the destination is not residence', !result('japan', 'in', [doc('jp', 'visa', '2030-01-01')]).resident);

/* ---------- When to ask, and the benefit line ---------- */
const dests = Object.values(data.destinations);
const noDocs = result('taiwan', 'in', []);
const callout = calloutText(noDocs, 'Indian passport holders', names);
check('callout: asked when a document could help', callout?.startsWith('Indian passport holders can get an online travel permit instead of a visa (up to 30 days) if they have a valid visa or residence card from the US') ?? false, callout);
check('callout: not asked once a document changed the result', calloutText(tw, 'x', names) === null);
check('callout: not asked when the passport result is already visa-free (Philippines)', calloutText(result('philippines', 'in', []), 'x', names) === null);
const india = specialRuleIssuers(P('in'), dests, today);
check('benefit line for India: 3 of 10 results could change', india.destinations.sort().join() === 'philippines,singapore,taiwan', india);
check('benefit line: top issuers by how many results they change (the US, the UK, Japan)', india.issuers.slice(0, 3).join() === 'us,gb,jp', india.issuers);
check('benefit line: nothing for a UK passport', specialRuleIssuers(P('gb'), dests, today).destinations.length === 0);
const forIndia = relevantIssuers(P('in'), dests, today);
check('issuers offered for India include the US, Schengen and the destinations', ['us', 'schengen', 'jp', 'th'].every((i) => forIndia.has(i)), [...forIndia.keys()]);
check('special documents: nothing offered', relevantIssuers(P('refugee-td'), dests, today).size === 0);
const changes = documentChanges(P('in'), dests, [], usVisa, ctx);
check('result screen: a US visa changes 3 results for India', changes.length === 3, changes);

/* ---------- Checklist uses finalResult ---------- */
const plan = (stops: { id: string; destinationId: string; arrival: string; nights: number }[], documents: TravelDocument[]) =>
  new Map(buildChecklist({ passport: P('in'), stops, destinations: data.destinations, documents, names, schengen, today: parseDay(today)! }).map((t) => [t.id, t]));
const withJapanCard = plan(
  [
    { id: 'a', destinationId: 'japan', arrival: '2027-03-01', nights: 5 },
    { id: 'b', destinationId: 'taiwan', arrival: '2027-03-06', nights: 10 },
  ],
  [doc('jp', 'residence', '2030-01-01'), doc('us', 'visa', '2027-12-31')],
);
check('checklist: Japan as returning resident (no visa task)', withJapanCard.has('a:resident') && !withJapanCard.has('a:apply'));
check('checklist: Taiwan uses a qualifying document, with its date', /^Carry your (Japan residence card \(valid until 1 Jan 2030\)|US visa \(valid until 31 Dec 2027\))$/.test(withJapanCard.get('b:carry-document')?.title ?? '') && withJapanCard.has('b:apply'), withJapanCard.get('b:carry-document')?.title);
check('checklist: no "doesn\'t count" warning when another document worked', ![...withJapanCard.keys()].some((k) => k.startsWith('b:doc-problem')));
const expiring = plan([{ id: 'c', destinationId: 'philippines', arrival: '2027-03-16', nights: 20 }], [doc('us', 'visa', '2027-03-25')]);
check('checklist: warns when the document expires during the stop', expiring.get('c:doc-expires')?.kind === 'warning', [...expiring.keys()]);
const lapsed = plan([{ id: 'd', destinationId: 'taiwan', arrival: '2027-03-16', nights: 5 }], [doc('us', 'visa', '2027-03-01')]);
check('checklist: an expired document is explained and the visa task stays', lapsed.has('d:doc-problem-0') && lapsed.has('d:apply'), [...lapsed.keys()]);

/* ---------- Before / after for an Indian passport ---------- */
console.log('\nIndian passport: no documents vs. a valid US visa (arriving 1 Mar 2027)');
console.log('Destination'.padEnd(14) + 'No documents'.padEnd(26) + 'With a US visa');
for (const dest of dests) {
  const before = result(dest, 'in', []);
  const after = result(dest, 'in', [usVisa]);
  const a = after.finalResult ? resultText(after.finalResult) : 'Returning resident';
  const changed = after.changedBy ? '  ← changed' : '';
  console.log(`${dest.name.padEnd(14)}${resultText(before.baseResult).padEnd(26)}${a}${changed}`);
}

console.log(failed ? `\n${failed} document test(s) failed` : '\nAll document tests passed.');
process.exit(failed ? 1 : 0);
