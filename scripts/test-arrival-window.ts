/**
 * Tests for arrival card window calculations (src/lib/arrival-window.ts). Part of `npm test`.
 * Covers: exact hours vs calendar days, late-night arrivals, overnight flights, different
 * departure/arrival time zones, missing times (safe assumptions), summer-time zones.
 */
import { computeWindow, formatLocal, localParts, windowLabel, zonedToInstant, type WindowCard } from '../src/lib/arrival-window.ts';
import { loadData } from '../src/data/load.ts';
import { buildClientData } from '../src/data/planner-data.ts';
import { buildChecklist, type TripStop } from '../src/lib/checklist.ts';
import { buildIcs } from '../src/lib/ics.ts';
import { reminderJobs, DEFAULT_REMINDERS } from '../src/lib/reminders.ts';
import { parseDay } from '../src/lib/dates.ts';

let failed = 0;
const eq = (name: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  console.log(`${ok ? '✓' : '✕'} ${name}${ok ? '' : `\n    got:  ${JSON.stringify(got)}\n    want: ${JSON.stringify(want)}`}`);
  if (!ok) failed++;
};
const card = (o: Partial<WindowCard>): WindowCard => ({ opensHoursBefore: 72, anchor: 'arrival', windowType: 'exact_hours', timezone: 'Asia/Singapore', ...o });
const iso = (d: Date) => d.toISOString().slice(0, 16) + 'Z';

// Time zone conversion basics.
eq('10:15pm Singapore = 14:15 UTC', iso(zonedToInstant('2026-12-10', '22:15', 'Asia/Singapore')), '2026-12-10T14:15Z');
eq('09:00 Tokyo = 00:00 UTC same day', iso(zonedToInstant('2026-12-10', '09:00', 'Asia/Tokyo')), '2026-12-10T00:00Z');
eq('00:30 Bangkok = 17:30 UTC the day before', iso(zonedToInstant('2026-12-11', '00:30', 'Asia/Bangkok')), '2026-12-10T17:30Z');
eq('summer time: 10:00 New York in July = 14:00 UTC', iso(zonedToInstant('2027-07-15', '10:00', 'America/New_York')), '2027-07-15T14:00Z');
eq('winter time: 10:00 New York in December = 15:00 UTC', iso(zonedToInstant('2026-12-15', '10:00', 'America/New_York')), '2026-12-15T15:00Z');
eq('round trip back to local time', localParts(zonedToInstant('2026-12-10', '22:15', 'Asia/Singapore'), 'Asia/Singapore'), { date: '2026-12-10', time: '22:15' });
eq('friendly format', formatLocal(zonedToInstant('2026-12-07', '22:15', 'Asia/Singapore'), 'Asia/Singapore'), 'Mon 7 Dec, 10:15pm');

// The window sentence.
eq('label: 72 hours, arrival', windowLabel(card({})), 'Opens 72 hours (3 days) before you land');
eq('label: 24 hours, departure', windowLabel(card({ opensHoursBefore: 24, anchor: 'departure' })), 'Opens 24 hours (1 day) before your flight departs');
eq('label: no fixed window', windowLabel(card({ opensHoursBefore: null })), null);

// Exact hours: opens exactly 72 h before landing, shown in destination time.
const a = computeWindow(card({}), { arrivalDate: '2026-12-10', arrivalTime: '22:15' })!;
eq('exact 72 h: opens Mon 7 Dec 22:15 Singapore', a.opensLocal, { date: '2026-12-07', time: '22:15' });
eq('exact 72 h: not approximate', a.approximate, false);

// Calendar days: opens at 00:00 local on the first allowed day, whatever the landing time.
const cal = card({ windowType: 'calendar_days', timezone: 'Asia/Bangkok' });
eq('calendar 3 days, late-night 23:50 arrival → 00:00 on day −3', computeWindow(cal, { arrivalDate: '2026-12-10', arrivalTime: '23:50' })!.opensLocal, { date: '2026-12-07', time: '00:00' });
eq('calendar 3 days, 00:30 arrival just after midnight → counts from that new day', computeWindow(cal, { arrivalDate: '2026-12-11', arrivalTime: '00:30' })!.opensLocal, { date: '2026-12-08', time: '00:00' });
eq('calendar days: arrival time not needed (not approximate)', computeWindow(cal, { arrivalDate: '2026-12-10' })!.approximate, false);
eq('calendar days crossing a month end', computeWindow(cal, { arrivalDate: '2027-03-02', arrivalTime: '08:00' })!.opensLocal, { date: '2027-02-27', time: '00:00' });

// Late-night arrival with an exact-hours window: opening is late at night too, 3 days earlier.
eq('exact 72 h, 23:55 arrival', computeWindow(card({ timezone: 'Asia/Manila' }), { arrivalDate: '2026-12-31', arrivalTime: '23:55' })!.opensLocal, { date: '2026-12-28', time: '23:55' });

// Missing arrival time on an exact window: assume 23:59 (never earlier than the real opening).
const noTime = computeWindow(card({}), { arrivalDate: '2026-12-10' })!;
eq('missing time: assumes 23:59', noTime.opensLocal, { date: '2026-12-07', time: '23:59' });
eq('missing time: marked approximate', noTime.approximate, true);

// Overnight flight, different time zones: London 21:30 on 9 Dec → Singapore 17:55 on 10 Dec.
const trip = { arrivalDate: '2026-12-10', arrivalTime: '17:55', departureDate: '2026-12-09', departureTime: '21:30', departureTz: 'Europe/London' };
const dep = computeWindow(card({ anchor: 'departure' }), trip)!;
eq('departure-anchored 72 h: opens Sun 6 Dec 21:30 London = Mon 7 Dec 05:30 Singapore', dep.opensLocal, { date: '2026-12-07', time: '05:30' });
eq('last chance = 24 h before departure (London 21:30 on 8 Dec = 21:30 UTC)', iso(dep.lastChanceAt), '2026-12-08T21:30Z');
const arr = computeWindow(card({}), trip)!;
eq('arrival-anchored on the same trip: opens 7 Dec 17:55 Singapore', arr.opensLocal, { date: '2026-12-07', time: '17:55' });
eq('arrival-anchored: last chance still 24 h before departure', iso(arr.lastChanceAt), '2026-12-08T21:30Z');

// Westbound date line: depart Los Angeles 23:00 on 9 Dec, land Taipei 05:30 on 11 Dec.
const tw = computeWindow(card({ windowType: 'calendar_days', timezone: 'Asia/Taipei', anchor: 'departure' }), {
  arrivalDate: '2026-12-11', arrivalTime: '05:30', departureDate: '2026-12-09', departureTime: '23:00', departureTz: 'America/Los_Angeles',
})!;
eq('calendar days from a departure on the other side of the date line (10 Dec in Taipei → 7 Dec)', tw.opensLocal, { date: '2026-12-07', time: '00:00' });

// Departure-anchored without departure details: counts from arrival (later = safe), approximate.
const noDep = computeWindow(card({ anchor: 'departure' }), { arrivalDate: '2026-12-10', arrivalTime: '10:00' })!;
eq('departure missing: counted from arrival', noDep.opensLocal, { date: '2026-12-07', time: '10:00' });
eq('departure missing: approximate', noDep.approximate, true);

// A departure typed after the arrival is ignored rather than trusted.
const bad = computeWindow(card({ anchor: 'departure' }), { arrivalDate: '2026-12-10', arrivalTime: '10:00', departureDate: '2026-12-12', departureTime: '10:00', departureTz: 'Asia/Singapore' })!;
eq('departure after arrival is ignored', [bad.opensLocal, bad.approximate], [{ date: '2026-12-07', time: '10:00' }, true]);

eq('no fixed window → nothing to calculate', computeWindow(card({ opensHoursBefore: null }), { arrivalDate: '2026-12-10' }), null);

/* ---------- The trip planner: checklist task, Done, calendar file, reminders ---------- */
const data = buildClientData(loadData());
const gb = data.passports.find((p) => p.id === 'gb')!;
const sgStop: TripStop = { id: 's1', destinationId: 'singapore', arrival: '2026-12-10', nights: 3, arrivalTime: '22:15', departureDate: '2026-12-10', departureTime: '08:00', remind: true };
const plan = (done: string[] = []) =>
  buildChecklist({ passport: gb, stops: [sgStop], destinations: data.destinations, today: parseDay('2026-11-28')!, doneTasks: new Set(done), homeTimeZone: 'Europe/London' });
const sgTask = plan().find((t) => t.id === 's1:arrival-card')!;
eq('planner task: opening in Singapore time', sgTask.title, `You can file the ${data.destinations.singapore!.arrivalCard.name} from Mon 7 Dec, 12:00am Singapore time`);
eq('planner task: dated on the opening day, can still be done until arrival', [sgTask.date, sgTask.dueBy], ['2026-12-07', '2026-12-10']);
eq('planner task: last chance = 24 h before the 08:00 London departure', sgTask.lastChanceAt, '2026-12-09T08:00:00.000Z');
const icsOpen = buildIcs([sgTask], () => 'Singapore', new Date('2026-11-28T00:00:00Z'));
eq('ics: timed opening event in UTC (00:00 Singapore = 16:00 UTC the day before)', icsOpen.includes('DTSTART:20261206T160000Z'), true);
eq('ics: last-chance event 24 h before departure', icsOpen.includes('DTSTART:20261209T080000Z') && icsOpen.includes('UID:s1:arrival-card:last-chance@entryready-asia'), true);
eq('ics: semicolons are escaped', buildIcs([{ ...sgTask, kind: 'document', title: 'a;b' }], () => 'X').includes(String.raw`a\;b`), true);
const doneTask = plan(['s1:arrival-card']).find((t) => t.id === 's1:arrival-card')!;
eq('Done: task marked done', doneTask.done, true);
eq('Done: no calendar events for a done card', buildIcs([doneTask], () => 'Singapore').includes('BEGIN:VEVENT'), false);
const jobs = reminderJobs([sgStop], [sgTask], DEFAULT_REMINDERS, new Date('2026-11-28T00:00:00Z'));
eq('reminders: one at the opening, one last chance', jobs.map((j) => [j.id, j.sendAt]), [
  ['s1:arrival-card', '2026-12-06T16:00:00.000Z'],
  ['s1:arrival-card:last-chance', '2026-12-09T08:00:00.000Z'],
]);
eq('reminders: none once done', reminderJobs([sgStop], [doneTask], DEFAULT_REMINDERS, new Date('2026-11-28T00:00:00Z')).length, 0);
// Second stop: the departure time zone is the previous stop's (Singapore → Manila, exact hours).
const phStop: TripStop = { id: 's2', destinationId: 'philippines', arrival: '2026-12-13', nights: 2, arrivalTime: '01:10', departureDate: '2026-12-12', departureTime: '22:30' };
const ph = buildChecklist({ passport: gb, stops: [sgStop, phStop], destinations: data.destinations, today: parseDay('2026-11-28')!, homeTimeZone: 'Europe/London' }).find((t) => t.id === 's2:arrival-card')!;
eq('second stop: late-night landing, exact hours in Manila time', ph.title.endsWith('from Thu 10 Dec, 1:10am Manila time'), true);
eq('second stop: last chance from the Singapore departure (22:30 SGT on 12 Dec = 14:30 UTC, minus 24 h)', ph.lastChanceAt, '2026-12-11T14:30:00.000Z');

console.log(failed ? `\n${failed} window test(s) failed` : '\nAll arrival-window tests passed.');
process.exit(failed ? 1 : 0);
