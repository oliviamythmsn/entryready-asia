/**
 * Tests for "Other visas or residence" (src/lib/documents.ts) and the checklist that uses it.
 * Part of `npm test`. Uses the real data files.
 */
import { loadData } from '../src/data/load.ts';
import { buildClientData, namesFrom, schengenFrom } from '../src/data/planner-data.ts';
import { effectiveRule, evaluateDocuments, relevantIssuers, type TravelDocument } from '../src/lib/documents.ts';
import { buildChecklist } from '../src/lib/checklist.ts';
import { parseDay } from '../src/lib/dates.ts';

const data = buildClientData(loadData());
const names = namesFrom(data.passports);
const schengen = schengenFrom(data.passports);
const P = (id: string) => data.passports.find((p) => p.id === id)!;
const D = (id: string) => data.destinations[id]!;
const today = '2026-11-28';
const arrival = '2027-03-01';
const doc = (issuer: string, type: TravelDocument['type'], validUntil: string): TravelDocument => ({ id: issuer + type, issuer, type, validUntil });
const ev = (dest: string, passport: string, documents: TravelDocument[], arr: string | null = arrival) =>
  evaluateDocuments({ dest: D(dest), passport: P(passport), documents, arrival: arr, today, names, schengen });

let failed = 0;
const check = (name: string, ok: boolean, extra: unknown = '') => {
  console.log(`${ok ? '✓' : '✕'} ${name}${extra ? `  ${JSON.stringify(extra)}` : ''}`);
  if (!ok) failed++;
};

// Concession: India + US visa → Philippines visa-free 30 days.
const none = ev('philippines', 'in', []);
check('no document: a better concession is offered as a hint', none.potential.some((c) => c.id === 'india-visa-holders') && !none.applied);
const us = ev('philippines', 'in', [doc('us', 'visa', '2028-01-01')]);
const usRule = effectiveRule(us)!;
check('valid US visa applies the concession', us.applied?.concession.id === 'india-visa-holders' && usRule.maxStayDays === 30 && usRule.verified === false, us.applied?.document);
check('says which document made the difference', us.applied?.document === 'United States visa');
const expired = ev('philippines', 'in', [doc('us', 'visa', '2027-02-01')]);
check('visa expiring before arrival does not count, with the reason', !expired.applied && /before you arrive/.test(expired.problems[0]?.reason ?? ''), expired.problems);
const noDate = ev('philippines', 'in', [doc('us', 'visa', '2026-12-01')], null);
check('without an arrival date, today is used', Boolean(noDate.applied));
const german = ev('philippines', 'in', [doc('de', 'visa', '2028-01-01')]);
check('a German visa counts as a Schengen document', german.applied?.concession.id === 'india-visa-holders');
const ukPassport = ev('philippines', 'gb', [doc('us', 'visa', '2028-01-01')]);
check('concession does not apply to other passports', !ukPassport.applied && ukPassport.potential.length === 0);

// Wrong document type: Taiwan's online travel authorization takes a visa or permanent residence.
const tw = ev('taiwan', 'in', [doc('us', 'temporary_residence', '2028-01-01')]);
check('wrong document type is explained', !tw.applied && /not a temporary residence permit/.test(tw.problems[0]?.reason ?? ''), tw.problems);
check('right type applies', ev('taiwan', 'in', [doc('us', 'permanent_residence', '2030-01-01')]).applied?.concession.id === 'online-travel-authorization');

// minValidityDays (test with a modified copy of the concession).
const strict = structuredClone(D('philippines'));
strict.visaPolicy.concessions![0]!.acceptedDocuments[0]!.minValidityDays = 180;
const short = evaluateDocuments({ dest: strict, passport: P('in'), documents: [doc('us', 'visa', '2027-04-01')], arrival, today, names, schengen });
check('minValidityDays: too short is explained', !short.applied && /180 days after arrival/.test(short.problems[0]?.reason ?? ''), short.problems);

// Returning residents.
const resident = ev('japan', 'gb', [doc('jp', 'permanent_residence', '2030-01-01')]);
check('residence permit from the destination → returning resident', Boolean(resident.resident) && effectiveRule(resident) === null && resident.resident!.rule.verified === false);
const oldPermit = ev('japan', 'in', [doc('jp', 'temporary_residence', '2027-01-01')]);
check('expired residence permit → tourist rules, with the reason', !oldPermit.resident && oldPermit.problems.length === 1, oldPermit.problems);
check("citizens don't get resident rules", !ev('japan', 'jp', [doc('jp', 'permanent_residence', '2030-01-01')]).resident);
check('a visa from the destination is not residence', !ev('japan', 'in', [doc('jp', 'visa', '2030-01-01')]).resident);

// Which issuers the section offers.
const all = data.passports.filter((p) => p.kind === 'national').map((p) => p.id);
const dests = Object.values(data.destinations);
const forIndia = relevantIssuers(P('in'), dests, today, all);
check('India: issuers include US, Schengen and the destinations', ['us', 'schengen', 'jp', 'th'].every((i) => forIndia.has(i)), [...forIndia.keys()]);
const forHk = relevantIssuers(P('hk'), dests, today, all);
check('Hong Kong: only destination residence permits', [...forHk.keys()].sort().join() === dests.map((d) => d.countryCode).sort().join() && [...forHk.values()].every((t) => !t.has('visa')));
check('special documents: nothing (section hidden)', relevantIssuers(P('refugee-td'), dests, today, all).size === 0);

// Checklist uses the documents per stop.
const stops = [
  { id: 'a', destinationId: 'japan', arrival: '2027-03-01', nights: 5 },
  { id: 'b', destinationId: 'philippines', arrival: '2027-03-06', nights: 20 },
];
const tasks = buildChecklist({
  passport: P('in'),
  stops,
  destinations: data.destinations,
  documents: [doc('jp', 'permanent_residence', '2030-01-01'), doc('us', 'visa', '2028-01-01')],
  names,
  schengen,
  today: parseDay(today)!,
});
const ids = tasks.map((t) => t.id);
check('checklist: Japan as returning resident (no visa task)', ids.includes('a:resident') && !ids.includes('a:apply'), ids);
check('checklist: Philippines with the US visa (carry it; 20 nights allowed)', ids.includes('b:carry-document') && !ids.includes('b:too-long'), ids);

console.log(failed ? `\n${failed} document test(s) failed` : '\nAll document tests passed.');
process.exit(failed ? 1 : 0);
