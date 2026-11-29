/**
 * Tests for arrival card window calculations (src/lib/arrival-window.ts). Part of `npm test`.
 * Covers: calendar days (arrival day included / excluded / not confirmed) vs exact hours, late-night
 * arrivals, overnight flights, departure-anchored windows across time zones, month boundaries,
 * countries with several time zones (Indonesia: Bali vs Jakarta vs Jayapura), and the trip
 * planner's tasks, calendar file and reminders.
 */
import {
  airportGroups,
  zonesExplainer,
  computeWindow,
  formatLocal,
  formatOpening,
  localParts,
  placeFor,
  windowLabel,
  zonedToInstant,
  zoneLabel,
  type ArrivalWindowSpec,
  type WindowPlace,
} from '../src/lib/arrival-window.ts';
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
const iso = (d: Date) => d.toISOString().slice(0, 16) + 'Z';

/* ---------- Places and windows used below ---------- */
const single = (city: string, timezone: string): WindowPlace => ({
  entry: { id: city.toLowerCase(), name: city, iata: 'XXX', city, timezone },
  zones: [timezone],
});
const SG = single('Singapore', 'Asia/Singapore');
const TOKYO = single('Tokyo', 'Asia/Tokyo');
const TAIPEI = single('Taipei', 'Asia/Taipei');
const days = (includesArrivalDay: boolean | null, o: Partial<Extract<ArrivalWindowSpec, { type: 'calendar_days' }>> = {}): ArrivalWindowSpec => ({
  type: 'calendar_days',
  days: 3,
  includesArrivalDay,
  anchor: 'arrival',
  systemTimezone: null,
  ...o,
});
const hours = (anchor: 'arrival' | 'departure' = 'arrival'): ArrivalWindowSpec => ({ type: 'exact_hours', hours: 72, anchor });
const opens = (w: ArrivalWindowSpec, place: WindowPlace, t: Parameters<typeof computeWindow>[2]) => {
  const r = computeWindow(w, place, t)!;
  return localParts(r.opensAt, place.entry.timezone);
};

/* ---------- Time zone basics ---------- */
eq('10:15pm Singapore = 14:15 UTC', iso(zonedToInstant('2026-12-10', '22:15', 'Asia/Singapore')), '2026-12-10T14:15Z');
eq('00:30 Bangkok = 17:30 UTC the day before', iso(zonedToInstant('2026-12-11', '00:30', 'Asia/Bangkok')), '2026-12-10T17:30Z');
eq('summer time: 10:00 New York in July = 14:00 UTC', iso(zonedToInstant('2027-07-15', '10:00', 'America/New_York')), '2027-07-15T14:00Z');
eq('winter time: 10:00 New York in December = 15:00 UTC', iso(zonedToInstant('2026-12-15', '10:00', 'America/New_York')), '2026-12-15T15:00Z');
eq('friendly format', formatLocal(zonedToInstant('2026-12-07', '22:15', 'Asia/Singapore'), 'Asia/Singapore'), 'Mon 7 Dec, 10:15pm');
const dec8 = zonedToInstant('2026-12-08', '12:00', 'Asia/Makassar');
eq('zone named in plain words: Bali', zoneLabel(dec8, 'Asia/Makassar', 'Bali'), 'Bali time (WITA, UTC+8)');
eq('zone named in plain words: Jakarta', zoneLabel(dec8, 'Asia/Jakarta', 'Jakarta'), 'Jakarta time (WIB, UTC+7)');
eq('zone named from the IANA id', zoneLabel(dec8, 'Asia/Hong_Kong'), 'Hong Kong time (UTC+8)');

/* ---------- The general sentence: days and hours are never mixed ---------- */
eq('label: calendar days', windowLabel(days(null)), 'Opens 3 days before you land');
eq('label: exact hours', windowLabel(hours()), 'Opens 72 hours before you land');
eq('label: departure anchor', windowLabel(hours('departure')), 'Opens 72 hours before your flight departs');
eq('label: no fixed window', windowLabel(null), null);

/* ---------- Calendar days ---------- */
const arrive10 = { arrivalDate: '2026-12-10', arrivalTime: '14:00' };
eq('3 days, arrival day counts (true): arrive 10 Dec → opens 8 Dec 00:00', opens(days(true), SG, arrive10), { date: '2026-12-08', time: '00:00' });
eq('3 days, arrival day does not count (false): → opens 7 Dec 00:00', opens(days(false), SG, arrive10), { date: '2026-12-07', time: '00:00' });
const unconfirmed = computeWindow(days(null), SG, arrive10)!;
eq('3 days, not confirmed (null): uses the LATER date, 8 Dec', localParts(unconfirmed.opensAt, 'Asia/Singapore'), { date: '2026-12-08', time: '00:00' });
eq('not confirmed: says "Opening date to be confirmed"', unconfirmed.toConfirm, ['Opening date to be confirmed']);
eq('shown as a date with the zone named', formatOpening(unconfirmed, SG), 'Tue 8 Dec, Singapore time (UTC+8)');
eq('late-night arrival 23:30: still 8 Dec', opens(days(true), SG, { arrivalDate: '2026-12-10', arrivalTime: '23:30' }), { date: '2026-12-08', time: '00:00' });
eq('late-night arrival 23:30, exact hours: 7 Dec 23:30', opens(hours(), SG, { arrivalDate: '2026-12-10', arrivalTime: '23:30' }), { date: '2026-12-07', time: '23:30' });
eq('month boundary: arrive 1 Mar 2027, arrival day counts → 27 Feb', opens(days(true), SG, { arrivalDate: '2027-03-01' }), { date: '2027-02-27', time: '00:00' });
eq('month boundary: arrive 1 Mar 2027, arrival day excluded → 26 Feb', opens(days(false), SG, { arrivalDate: '2027-03-01' }), { date: '2027-02-26', time: '00:00' });
eq('month boundary in a leap year: arrive 1 Mar 2028 → 28 Feb', opens(days(true), SG, { arrivalDate: '2028-03-01' }), { date: '2028-02-28', time: '00:00' });
eq('single zone, no landing time: not approximate (the time changes nothing)', computeWindow(days(true), SG, { arrivalDate: '2026-12-10' })!.approximate, false);

/* ---------- Exact hours ---------- */
eq('72 hours before landing at 10:15pm', opens(hours(), SG, { arrivalDate: '2026-12-10', arrivalTime: '22:15' }), { date: '2026-12-07', time: '22:15' });
const noTime = computeWindow(hours(), SG, { arrivalDate: '2026-12-10' })!;
eq('exact hours without a landing time: latest time assumed, and said', [localParts(noTime.opensAt, 'Asia/Singapore'), noTime.approximate, /late in the day/.test(noTime.assumption ?? '')], [{ date: '2026-12-07', time: '23:59' }, true, true]);

/* ---------- Overnight flights and departure-anchored windows ---------- */
// Overnight flight crossing midnight: Bangkok 23:00 on 9 Dec → Tokyo 07:00 on 10 Dec (arrival-anchored).
eq('overnight flight, arrival anchor: counts from the landing date in Tokyo (10 Dec) → 8 Dec', opens(days(true), TOKYO, { arrivalDate: '2026-12-10', arrivalTime: '07:00', departureDate: '2026-12-09', departureTime: '23:00', departureTz: 'Asia/Bangkok' }), { date: '2026-12-08', time: '00:00' });
// London 21:30 on 9 Dec → Singapore 17:55 on 10 Dec, departure-anchored 72 hours.
const london = { arrivalDate: '2026-12-10', arrivalTime: '17:55', departureDate: '2026-12-09', departureTime: '21:30', departureTz: 'Europe/London' };
const dep = computeWindow(hours('departure'), SG, london)!;
eq('departure anchor, exact hours: London 21:30 on 6 Dec = Singapore 05:30 on 7 Dec', localParts(dep.opensAt, 'Asia/Singapore'), { date: '2026-12-07', time: '05:30' });
eq('departure city in another zone: shown in both', formatOpening(dep, SG, 'London'), '5:30am Mon 7 Dec, Singapore time (UTC+8) = 9:30pm Sun 6 Dec, London time (UTC+0)');
eq('last chance = 24 h before departure', iso(dep.lastChanceAt), '2026-12-08T21:30Z');
eq('departure anchor, calendar days: counts from the London departure date (9 Dec) → 7 Dec', opens(days(true, { anchor: 'departure' }), SG, london), { date: '2026-12-07', time: '00:00' });
// Los Angeles 23:00 on 9 Dec → Taipei 05:30 on 11 Dec (across the date line).
const la = { arrivalDate: '2026-12-11', arrivalTime: '05:30', departureDate: '2026-12-09', departureTime: '23:00', departureTz: 'America/Los_Angeles' };
eq('departure anchor across the date line: LA date 9 Dec → opens 7 Dec 00:00 Taipei', opens(days(true, { anchor: 'departure' }), TAIPEI, la), { date: '2026-12-07', time: '00:00' });
eq('…and the same window anchored on arrival (11 Dec Taipei) → 9 Dec', opens(days(true), TAIPEI, la), { date: '2026-12-09', time: '00:00' });
const noDep = computeWindow(hours('departure'), SG, { arrivalDate: '2026-12-10', arrivalTime: '10:00' })!;
eq('departure anchor without a departure: counted from arrival, approximate', [localParts(noDep.opensAt, 'Asia/Singapore'), noDep.approximate], [{ date: '2026-12-07', time: '10:00' }, true]);
const bad = computeWindow(hours('departure'), SG, { arrivalDate: '2026-12-10', arrivalTime: '10:00', departureDate: '2026-12-12', departureTime: '10:00', departureTz: 'Asia/Singapore' })!;
eq('a departure after the arrival is ignored', [localParts(bad.opensAt, 'Asia/Singapore'), bad.approximate], [{ date: '2026-12-07', time: '10:00' }, true]);
eq('no fixed window → nothing to calculate', computeWindow(null, SG, { arrivalDate: '2026-12-10' }), null);

/* ---------- Countries with several time zones (Indonesia) ---------- */
const data = buildClientData(loadData());
const id = data.destinations.indonesia!;
const BALI = placeFor(id, 'dps');
const JAKARTA = placeFor(id, 'cgk');
const JAYAPURA = placeFor(id, 'djj');
eq('Indonesia defaults to Bali', placeFor(id).entry.iata, 'DPS');
eq('Indonesia has three zones', [...BALI.zones].sort(), ['Asia/Jakarta', 'Asia/Jayapura', 'Asia/Makassar']);
const idWin = days(null); // as in the data: arrival day and system zone not confirmed
const bali = computeWindow(idWin, BALI, { arrivalDate: '2026-12-10', arrivalTime: '14:00' })!;
eq('Bali, zone not confirmed: latest opening = midnight Jakarta = 1:00am Bali, 8 Dec', formatOpening(bali, BALI), '1:00am Tue 8 Dec, Bali time (WITA, UTC+8)');
eq('Bali: both caveats shown', bali.toConfirm, ['Opening date to be confirmed', 'Exact opening time to be confirmed']);
const jkt = computeWindow(idWin, JAKARTA, { arrivalDate: '2026-12-10', arrivalTime: '14:00' })!;
eq('Jakarta, same window: the same moment, midnight Jakarta time', [jkt.opensAt.getTime() === bali.opensAt.getTime(), formatOpening(jkt, JAKARTA)], [true, 'Tue 8 Dec, Jakarta time (WIB, UTC+7)']);
const jay = computeWindow(idWin, JAYAPURA, { arrivalDate: '2026-12-10', arrivalTime: '10:00' })!;
eq('Jayapura arrival: 2:00am Jayapura time (WIT), 8 Dec', formatOpening(jay, JAYAPURA), '2:00am Tue 8 Dec, Jayapura time (WIT, UTC+9)');
const jayEarly = computeWindow(idWin, JAYAPURA, { arrivalDate: '2026-12-10', arrivalTime: '01:00' })!;
eq('Jayapura 1:00am arrival (still 9 Dec in Jakarta): latest opening is 1:00am WIT, 8 Dec', formatOpening(jayEarly, JAYAPURA), '1:00am Tue 8 Dec, Jayapura time (WIT, UTC+9)');
const entryZone = computeWindow(days(null, { systemTimezone: 'entry_point' }), BALI, { arrivalDate: '2026-12-10', arrivalTime: '14:00' })!;
eq('systemTimezone "entry_point": midnight Bali time, no zone caveat', [formatOpening(entryZone, BALI), entryZone.toConfirm], ['Tue 8 Dec, Bali time (WITA, UTC+8)', ['Opening date to be confirmed']]);
const baliHours = computeWindow(hours(), BALI, { arrivalDate: '2026-12-10', arrivalTime: '22:15' })!;
eq('hours-based window shown in WITA', formatOpening(baliHours, BALI), '10:15pm Mon 7 Dec, Bali time (WITA, UTC+8)');
const baliNoTime = computeWindow(idWin, BALI, { arrivalDate: '2026-12-10' })!;
// 23:59 in Bali is already 11 Dec in Jayapura (WIT), so the safe (latest) opening is 9 Dec 00:00 WIT = 11:00pm Bali on 8 Dec.
eq('several zones and no landing time: latest assumed and said', [formatOpening(baliNoTime, BALI), baliNoTime.approximate], ['11:00pm Tue 8 Dec, Bali time (WITA, UTC+8)', true]);

/* ---------- The trip planner: checklist task, Done, calendar file, reminders ---------- */
const gb = data.passports.find((p) => p.id === 'gb')!;
const sgStop: TripStop = { id: 's1', destinationId: 'singapore', arrival: '2026-12-10', nights: 3, arrivalTime: '22:15', departureDate: '2026-12-10', departureTime: '08:00', remind: true };
const plan = (done: string[] = []) =>
  buildChecklist({ passport: gb, stops: [sgStop], destinations: data.destinations, today: parseDay('2026-11-28')!, doneTasks: new Set(done), homeTimeZone: 'Europe/London' });
const sgTask = plan().find((t) => t.id === 's1:arrival-card')!;
eq(
  'planner task: the calculated opening, in both zones (flight from London)',
  sgTask.title,
  `You can file the ${data.destinations.singapore!.arrivalCard.name} from midnight Tue 8 Dec, Singapore time (UTC+8) = 4:00pm Mon 7 Dec, London time (UTC+0)`,
);
eq('planner task: says the opening date is to be confirmed', /Opening date to be confirmed/.test(sgTask.detail), true);
eq('planner task: dated on the opening day, can still be done until arrival', [sgTask.date, sgTask.dueBy], ['2026-12-08', '2026-12-10']);
eq('planner task: last chance = 24 h before the 08:00 London departure', sgTask.lastChanceAt, '2026-12-09T08:00:00.000Z');
const icsOpen = buildIcs([sgTask], () => 'Singapore', new Date('2026-11-28T00:00:00Z'));
eq('ics: timed opening event (midnight Singapore = 16:00 UTC the day before)', icsOpen.includes('DTSTART:20261207T160000Z'), true);
eq('ics: last-chance event 24 h before departure', icsOpen.includes('DTSTART:20261209T080000Z') && icsOpen.includes('UID:s1:arrival-card:last-chance@entryready-asia'), true);
eq('ics: semicolons are escaped', buildIcs([{ ...sgTask, kind: 'document', title: 'a;b' }], () => 'X').includes(String.raw`a\;b`), true);
const doneTask = plan(['s1:arrival-card']).find((t) => t.id === 's1:arrival-card')!;
eq('Done: task marked done', doneTask.done, true);
eq('Done: no calendar events for a done card', buildIcs([doneTask], () => 'Singapore').includes('BEGIN:VEVENT'), false);
const jobs = reminderJobs([sgStop], [sgTask], DEFAULT_REMINDERS, new Date('2026-11-28T00:00:00Z'));
eq('reminders: one at the opening, one last chance', jobs.map((j) => [j.id, j.sendAt]), [
  ['s1:arrival-card', '2026-12-07T16:00:00.000Z'],
  ['s1:arrival-card:last-chance', '2026-12-09T08:00:00.000Z'],
]);
eq('reminders: none once done', reminderJobs([sgStop], [doneTask], DEFAULT_REMINDERS, new Date('2026-11-28T00:00:00Z')).length, 0);
// Second stop flies from Singapore (same clock), exact hours, late-night landing in Manila.
const phStop: TripStop = { id: 's2', destinationId: 'philippines', arrival: '2026-12-13', nights: 2, arrivalTime: '01:10', departureDate: '2026-12-12', departureTime: '22:30' };
const ph = buildChecklist({ passport: gb, stops: [sgStop, phStop], destinations: data.destinations, today: parseDay('2026-11-28')!, homeTimeZone: 'Europe/London' }).find((t) => t.id === 's2:arrival-card')!;
eq('second stop: exact hours in Manila time (no second zone: same clock as Singapore)', ph.title.endsWith('from 1:10am Thu 10 Dec, Manila time (UTC+8)'), true);
eq('second stop: last chance from the Singapore departure (22:30 SGT on 12 Dec, minus 24 h)', ph.lastChanceAt, '2026-12-11T14:30:00.000Z');
// Indonesia stop: the chosen airport changes the zone shown.
const idStop = (entryPointId?: string): TripStop => ({ id: 's3', destinationId: 'indonesia', arrival: '2026-12-10', nights: 4, arrivalTime: '14:00', ...(entryPointId ? { entryPointId } : {}) });
const idTitle = (ep?: string) =>
  buildChecklist({ passport: gb, stops: [idStop(ep)], destinations: data.destinations, today: parseDay('2026-11-28')!, homeTimeZone: 'Asia/Makassar' }).find((t) => t.id === 's3:arrival-card')!.title;
eq('Indonesia stop, default airport (Bali)', idTitle().endsWith('from 1:00am Tue 8 Dec, Bali time (WITA, UTC+8)'), true);
eq('Indonesia stop, Jakarta airport (home zone differs, so both shown)', idTitle('cgk').endsWith('from midnight Tue 8 Dec, Jakarta time (WIB, UTC+7) = 1:00am Tue 8 Dec, Makassar time (WITA, UTC+8)'), true);

// "Somewhere else / not sure yet": the safe (latest) opening, in the westernmost zone, with a note.
const unsure = buildChecklist({ passport: gb, stops: [idStop('unsure')], destinations: data.destinations, today: parseDay('2026-11-28')!, homeTimeZone: 'Asia/Jakarta' }).find((t) => t.id === 's3:arrival-card')!;
eq('Indonesia stop, not sure yet: counted in Jakarta time (latest opening)', unsure.title.includes('Jakarta time (WIB, UTC+7)'), true);
eq('Indonesia stop, not sure yet: says the time depends on the airport', /Exact time depends on your airport/.test(unsure.detail), true);
const idDest = data.destinations['indonesia']!;
eq('airport groups: default zone first, then by UTC offset', airportGroups(idDest).map((g) => g.label), [
  'Central Indonesia time (WITA, UTC+8)',
  'Western Indonesia time (WIB, UTC+7)',
  'Eastern Indonesia time (WIT, UTC+9)',
]);
eq('zones explainer', zonesExplainer(idDest), 'Indonesia has 3 time zones. Bali is 1 hour ahead of Jakarta, so the arrival card opens at a different time.');
eq('single-zone country: "not sure yet" is ignored (normal airport)', placeFor(data.destinations['japan']!, 'unsure').unsure, undefined);

console.log(failed ? `\n${failed} window test(s) failed` : '\nAll arrival-window tests passed.');
process.exit(failed ? 1 : 0);
