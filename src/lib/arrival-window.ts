/**
 * ARRIVAL CARD FILING WINDOWS: exact, time-zone-aware opening times.
 *
 * Data (arrivalCard.window in each destination file), two kinds that are NEVER converted
 * into each other:
 *   { type: "calendar_days", days: 3, includesArrivalDay, anchor, systemTimezone }
 *       Opens at 00:00 on a calendar day:
 *         includesArrivalDay true  → arrival date − (days − 1)   (3 days, arrive 10 Dec → 8 Dec)
 *         includesArrivalDay false → arrival date − days         (3 days, arrive 10 Dec → 7 Dec)
 *         includesArrivalDay null  → not confirmed: use the LATER date (same as true), so we never
 *                                    tell anyone to file before the system accepts it
 *       systemTimezone: the zone the official system counts days in (IANA), "entry_point" (local
 *         time at the arrival airport), or null = not confirmed → compute the opening in every
 *         zone the country has and use the LATEST moment.
 *   { type: "exact_hours", hours: 72, anchor }
 *       Opens exactly that many hours before the anchor moment.
 *   anchor: "arrival" (when you land, in the arrival airport's zone) or "departure" (when your
 *           flight leaves, in the departure city's zone).
 *
 * Countries can have several entry points (airports) in different zones (Indonesia: WIB, WITA,
 * WIT). Times are shown in the traveller's arrival-airport time, and also in their departure
 * city's time when that differs.
 *
 * Times are real moments (JavaScript Date = an instant in UTC), converted to and from local clock
 * times with the built-in Intl time-zone database. Missing times use the SAFE assumption (the
 * latest possible moment), so an opening is never shown earlier than the real one.
 * Pure functions: used at build time, in the browser and in tests (scripts/test-arrival-window.ts).
 */

export type ArrivalWindowSpec =
  | {
      type: 'calendar_days';
      days: number;
      includesArrivalDay: boolean | null;
      anchor: 'arrival' | 'departure';
      systemTimezone: string | null;
    }
  | { type: 'exact_hours'; hours: number; anchor: 'arrival' | 'departure' };

export interface EntryPoint {
  id: string;
  name: string;
  iata: string;
  city: string;
  timezone: string;
}

/** Where the traveller lands, plus every zone the country's entry points use. */
export interface WindowPlace {
  entry: EntryPoint;
  zones: string[];
  /** true when the traveller chose "Somewhere else / not sure yet" (several time zones). */
  unsure?: boolean;
}

/**
 * The "Somewhere else / not sure yet" choice for countries with several time zones.
 * It uses the zone with the SMALLEST UTC offset (e.g. Jakarta, UTC+7, for Indonesia): a fixed local
 * date or time there is the LATEST moment, so we never say a form is open before it really is.
 */
export const UNSURE_ENTRY = 'unsure';

/** The entry point to use (the chosen one, else the destination's default). */
export function pickEntryPoint(dest: { entryPoints: EntryPoint[]; defaultEntryPoint: string }, id?: string | null): EntryPoint {
  return dest.entryPoints.find((e) => e.id === id) ?? dest.entryPoints.find((e) => e.id === dest.defaultEntryPoint) ?? dest.entryPoints[0]!;
}

export function placeFor(dest: { entryPoints: EntryPoint[]; defaultEntryPoint: string }, entryPointId?: string | null): WindowPlace {
  const zones = [...new Set(dest.entryPoints.map((e) => e.timezone))];
  if (entryPointId === UNSURE_ENTRY && zones.length > 1) {
    const now = new Date();
    const westmost = [...dest.entryPoints].sort((a, b) => offsetMinutes(now, a.timezone) - offsetMinutes(now, b.timezone))[0]!;
    // The default airport in that zone if there is one (Jakarta rather than Medan), else the first.
    const def = dest.entryPoints.find((e) => e.timezone === westmost.timezone && e.id === dest.defaultEntryPoint);
    return { entry: def ?? dest.entryPoints.find((e) => e.timezone === westmost.timezone)!, zones, unsure: true };
  }
  return { entry: pickEntryPoint(dest, entryPointId), zones };
}

/** Plain names for time zones that have an official name; others use "<city> time". */
const ZONE_NAME: Record<string, string> = {
  'Asia/Jakarta': 'Western Indonesia time',
  'Asia/Makassar': 'Central Indonesia time',
  'Asia/Jayapura': 'Eastern Indonesia time',
};

/**
 * Airports grouped by time zone for "Where in <country> are you landing?":
 *   [{ tz, label: "Central Indonesia time (WITA, UTC+8)", entries: [Bali, Lombok, Makassar] }, …]
 * The group with the default airport comes first, then by UTC offset.
 */
export function airportGroups(dest: { entryPoints: EntryPoint[]; defaultEntryPoint: string }): { tz: string; label: string; entries: EntryPoint[] }[] {
  const now = new Date();
  const byZone = new Map<string, EntryPoint[]>();
  for (const e of dest.entryPoints) byZone.set(e.timezone, [...(byZone.get(e.timezone) ?? []), e]);
  const defTz = pickEntryPoint(dest).timezone;
  return [...byZone.entries()]
    .sort(([a], [b]) => (a === defTz ? -1 : b === defTz ? 1 : offsetMinutes(now, a) - offsetMinutes(now, b)))
    .map(([tz, entries]) => {
      const abbr = ZONE_ABBR[tz];
      const name = ZONE_NAME[tz] ?? `${cityFromZone(tz)} time`;
      return { tz, label: `${name} (${abbr ? `${abbr}, ` : ''}${utcOffsetText(now, tz)})`, entries };
    });
}

/** "Indonesia has 3 time zones. Bali is 1 hour ahead of Jakarta, so the arrival card opens at a different time." */
export function zonesExplainer(dest: { name: string; entryPoints: EntryPoint[]; defaultEntryPoint: string }): string {
  const groups = airportGroups(dest);
  const now = new Date();
  const def = pickEntryPoint(dest);
  const other = groups.find((g) => g.tz !== def.timezone);
  let compare = '';
  if (other) {
    const diff = (offsetMinutes(now, def.timezone) - offsetMinutes(now, other.tz)) / 60;
    const hours = Math.abs(diff);
    const city = other.entries[0]!.city;
    compare = ` ${def.city} is ${hours} hour${hours === 1 ? '' : 's'} ${diff > 0 ? 'ahead of' : 'behind'} ${city}, so the arrival card opens at a different time.`;
  }
  return `${dest.name} has ${groups.length} time zones.${compare}`;
}

/** "Bali time" for the landing-time hint; "local time where you land" when not sure. */
export function landingClock(place: WindowPlace): string {
  return place.unsure ? 'local time where you land' : `${place.entry.city} time`;
}

/* ---------- Time zone helpers ---------- */

const partsFormatter = new Map<string, Intl.DateTimeFormat>();
function fmt(tz: string): Intl.DateTimeFormat {
  let f = partsFormatter.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-GB', {
      timeZone: tz,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    partsFormatter.set(tz, f);
  }
  return f;
}

/** The local calendar date and clock time of an instant in a time zone. */
export function localParts(instant: Date, tz: string): { date: string; time: string } {
  const p = Object.fromEntries(fmt(tz).formatToParts(instant).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}

/** Minutes the zone is ahead of UTC at that instant (Singapore = 480). */
export function offsetMinutes(instant: Date, tz: string): number {
  const p = Object.fromEntries(fmt(tz).formatToParts(instant).map((x) => [x.type, x.value]));
  const asUtc = Date.UTC(+p.year!, +p.month! - 1, +p.day!, +p.hour!, +p.minute!, +p.second!);
  return Math.round((asUtc - Math.floor(instant.getTime() / 1000) * 1000) / 60000);
}

/** "2026-12-10" + "22:15" in "Asia/Singapore" → the exact instant. */
export function zonedToInstant(date: string, time: string, tz: string): Date {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const [hh, mm] = time.split(':').map(Number) as [number, number];
  const guess = Date.UTC(y, m - 1, d, hh, mm);
  // Two passes handle zones whose offset changes (summer time) near the guess.
  let instant = new Date(guess - offsetMinutes(new Date(guess), tz) * 60000);
  instant = new Date(guess - offsetMinutes(instant, tz) * 60000);
  return instant;
}

/** "2026-12-10" minus n days → "2026-12-07" (pure calendar arithmetic, month/year safe). */
export function minusDays(date: string, n: number): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d - n)).toISOString().slice(0, 10);
}

/** "Mon 8 Dec" in the zone. */
export function formatDayIn(instant: Date, tz: string): string {
  return new Intl.DateTimeFormat('en-GB', { timeZone: tz, weekday: 'short', day: 'numeric', month: 'short' })
    .format(instant)
    .replace(',', '');
}

/** "10:15pm", "1:00am", or "midnight" in the zone. */
export function formatTimeIn(instant: Date, tz: string): string {
  if (localParts(instant, tz).time === '00:00') return 'midnight';
  return new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: 'numeric', minute: '2-digit', hour12: true })
    .format(instant)
    .replace(/\s/g, '')
    .toLowerCase();
}

/** "Mon 7 Dec, 10:15pm" in the given zone. */
export function formatLocal(instant: Date, tz: string): string {
  return `${formatDayIn(instant, tz)}, ${formatTimeIn(instant, tz)}`;
}

/** Official Indonesian zone names; other zones are named by place + UTC offset only. */
const ZONE_ABBR: Record<string, string> = { 'Asia/Jakarta': 'WIB', 'Asia/Makassar': 'WITA', 'Asia/Jayapura': 'WIT' };

/** "UTC+8", "UTC+5:30", "UTC−5" at that instant. */
export function utcOffsetText(instant: Date, tz: string): string {
  const m = offsetMinutes(instant, tz);
  const sign = m < 0 ? '−' : '+';
  const a = Math.abs(m);
  return `UTC${sign}${Math.floor(a / 60)}${a % 60 ? `:${String(a % 60).padStart(2, '0')}` : ''}`;
}

/** "Asia/Hong_Kong" → "Hong Kong". */
export const cityFromZone = (tz: string) => (tz.split('/').pop() ?? tz).replace(/_/g, ' ');

/** "Bali time (WITA, UTC+8)", "Singapore time (UTC+8)". */
export function zoneLabel(instant: Date, tz: string, place?: string): string {
  const abbr = ZONE_ABBR[tz];
  return `${place ?? cityFromZone(tz)} time (${abbr ? `${abbr}, ` : ''}${utcOffsetText(instant, tz)})`;
}

/** The visitor's own time zone, or UTC if unknown. */
export const browserTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

/* ---------- General sentences (no trip dates) ---------- */

const anchorWords = (a: 'arrival' | 'departure') => (a === 'arrival' ? 'you land' : 'your flight departs');

/** "Opens 3 days before you land" / "Opens 72 hours before you land". Days and hours are never mixed. */
export function windowLabel(w: ArrivalWindowSpec | null): string | null {
  if (!w) return null;
  return w.type === 'calendar_days'
    ? `Opens ${w.days} day${w.days === 1 ? '' : 's'} before ${anchorWords(w.anchor)}`
    : `Opens ${w.hours} hour${w.hours === 1 ? '' : 's'} before ${anchorWords(w.anchor)}`;
}

/** One short line on how it is counted. */
export function windowDetail(w: ArrivalWindowSpec | null): string | null {
  if (!w) return null;
  if (w.type === 'exact_hours') return `Counted in exact hours from the moment ${anchorWords(w.anchor)}.`;
  const day = w.includesArrivalDay === true ? ' The arrival day counts as one of the days.' : w.includesArrivalDay === false ? " The arrival day doesn't count." : '';
  return `Counted in calendar days: it opens at midnight on the first allowed day.${day}`;
}

/** What still has to be confirmed about this window (shown in small text). */
export function windowToConfirm(w: ArrivalWindowSpec | null, zones: string[]): string[] {
  if (!w || w.type !== 'calendar_days') return [];
  const out: string[] = [];
  if (w.includesArrivalDay === null) out.push('Opening date to be confirmed');
  if (w.systemTimezone === null && new Set(zones).size > 1) out.push('Exact opening time to be confirmed');
  return out;
}

/* ---------- The calculation ---------- */

export interface TripTimes {
  /** Arrival date and time in the ARRIVAL AIRPORT's local time. Time optional. */
  arrivalDate: string;
  arrivalTime?: string | null;
  /** Departure date and time in the time zone you fly FROM (departureTz). Optional. */
  departureDate?: string | null;
  departureTime?: string | null;
  departureTz?: string | null;
}

export interface WindowResult {
  /** The exact moment the window opens. */
  opensAt: Date;
  /** Zone the opening is shown in (the arrival airport's). */
  displayTz: string;
  /** Local date/time of the opening in displayTz. */
  opensLocal: { date: string; time: string };
  /** true when a clock time should be shown (exact hours, or not midnight in displayTz). */
  showTime: boolean;
  /** The traveller's departure-city zone, when its clock differs at the opening (show both). */
  otherTz: string | null;
  /** 24 hours before departure (or before arrival if no departure was given). */
  lastChanceAt: Date;
  /** true when a missing time could change the answer (a safe assumption was used). */
  approximate: boolean;
  assumption: string | null;
  /** Small-print caveats, e.g. "Opening date to be confirmed". */
  toConfirm: string[];
}

/** Opening moment for one set of anchor times (used twice when a time is missing). */
function openingFor(w: ArrivalWindowSpec, place: WindowPlace, arrivalAt: Date, departureAt: Date | null, departureTz: string): Date {
  const anchorAt = w.anchor === 'departure' && departureAt ? departureAt : arrivalAt;
  if (w.type === 'exact_hours') return new Date(anchorAt.getTime() - w.hours * 3600_000);

  // Calendar days: how many days back the first allowed day is.
  const back = w.includesArrivalDay === false ? w.days : w.days - 1; // null → the later date (like true)
  const zones = w.systemTimezone === 'entry_point' ? [place.entry.timezone] : w.systemTimezone ? [w.systemTimezone] : [...new Set([place.entry.timezone, ...place.zones])];
  let latest = 0;
  for (const z of zones) {
    // Arrival: the arrival date as the system's clock sees it. Departure: the departure city's date.
    const anchorDay = w.anchor === 'departure' && departureAt ? localParts(departureAt, departureTz).date : localParts(anchorAt, z).date;
    latest = Math.max(latest, zonedToInstant(minusDays(anchorDay, back), '00:00', z).getTime());
  }
  return new Date(latest);
}

/**
 * When does the window open for this trip? null when the card has no fixed window.
 * Missing times: computed with both the earliest (00:00) and latest (23:59) time; the later
 * opening is used, and it is marked approximate only when the two differ.
 */
export function computeWindow(w: ArrivalWindowSpec | null, place: WindowPlace, t: TripTimes): WindowResult | null {
  if (!w) return null;
  const assumptions: string[] = [];
  const entryTz = place.entry.timezone;
  const depTz = t.departureTz || entryTz;

  const arrival = (time: string) => zonedToInstant(t.arrivalDate, time, entryTz);
  const departure = (time: string) => (t.departureDate ? zonedToInstant(t.departureDate, time, depTz) : null);
  let arrLate = arrival(t.arrivalTime || '23:59');
  let arrEarly = arrival(t.arrivalTime || '00:00');
  let depLate = departure(t.departureTime || '23:59');
  let depEarly = departure(t.departureTime || '00:00');

  if (depEarly && depEarly.getTime() > arrLate.getTime()) {
    // A departure after the arrival is a typing mistake: ignore it rather than give wrong times.
    assumptions.push('the departure is after the arrival, so it was ignored');
    depLate = depEarly = null;
  } else if (depLate && depLate.getTime() > arrLate.getTime()) depLate = arrLate; // can't leave after landing
  if (w.anchor === 'departure' && !depLate) {
    // Departure is always before arrival, so counting from arrival gives a later (safe) opening.
    assumptions.push('no departure date given, so we counted from your arrival');
  }

  const late = openingFor(w, place, arrLate, depLate, depTz);
  const early = openingFor(w, place, arrEarly, depEarly, depTz);
  if (late.getTime() !== early.getTime()) {
    const missing = w.anchor === 'departure' && depLate ? 'departure' : 'landing';
    assumptions.push(`no ${missing} time given, so we assumed late in the day`);
  }

  const opensLocal = localParts(late, entryTz);
  const otherTz = t.departureTz && offsetMinutes(late, t.departureTz) !== offsetMinutes(late, entryTz) ? t.departureTz : null;
  return {
    opensAt: late,
    displayTz: entryTz,
    opensLocal,
    showTime: w.type === 'exact_hours' || opensLocal.time !== '00:00' || otherTz !== null,
    otherTz,
    lastChanceAt: new Date((depLate ?? arrLate).getTime() - 24 * 3600_000),
    approximate: assumptions.length > 0,
    assumption: assumptions.length ? assumptions.join('; ') : null,
    toConfirm: place.unsure ? [...windowToConfirm(w, place.zones), 'Exact time depends on your airport'] : windowToConfirm(w, place.zones),
  };
}

/**
 * The opening in words, always with the zone named:
 *   "Mon 8 Dec, Singapore time (UTC+8)"
 *   "1:00am Mon 8 Dec, Bali time (WITA, UTC+8)"
 *   "… = 11:00pm Sun 7 Dec, Hong Kong time (UTC+8)" when the departure city's clock differs.
 */
export function formatOpening(r: WindowResult, place: WindowPlace, otherPlace?: string): string {
  const main = r.showTime
    ? `${formatTimeIn(r.opensAt, r.displayTz)} ${formatDayIn(r.opensAt, r.displayTz)}, ${zoneLabel(r.opensAt, r.displayTz, place.entry.city)}`
    : `${formatDayIn(r.opensAt, r.displayTz)}, ${zoneLabel(r.opensAt, r.displayTz, place.entry.city)}`;
  if (!r.otherTz) return main;
  return `${main} = ${formatTimeIn(r.opensAt, r.otherTz)} ${formatDayIn(r.opensAt, r.otherTz)}, ${zoneLabel(r.opensAt, r.otherTz, otherPlace)}`;
}
