/**
 * ARRIVAL CARD FILING WINDOWS: exact, time-zone-aware opening times.
 *
 * Data (arrivalCard in each destination file):
 *   opensHoursBefore  72 = opens 72 hours (3 days) before the anchor; null = no fixed window
 *   anchor            "arrival" (when you land) | "departure" (when your flight leaves)
 *   windowType        "exact_hours":  opens exactly N hours before the anchor moment
 *                     "calendar_days": opens at 00:00 destination time on the first allowed
 *                                      day = anchor date (in destination time) − N/24 days
 *   timezone          IANA zone of the destination, e.g. "Asia/Singapore"
 *
 * Times are handled as real moments (JavaScript Date = an instant in UTC) and converted
 * to and from local clock times with the built-in Intl time-zone database, so late-night
 * arrivals, overnight flights and different departure/arrival time zones are correct.
 * Pure functions: used at build time, in the browser and in tests (scripts/test-arrival-window.ts).
 */

export interface WindowCard {
  opensHoursBefore: number | null;
  anchor: 'arrival' | 'departure';
  windowType: 'exact_hours' | 'calendar_days';
  timezone: string;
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

/** "Sun 7 Dec, 10:15pm" in the given zone. */
export function formatLocal(instant: Date, tz: string): string {
  const day = new Intl.DateTimeFormat('en-GB', { timeZone: tz, weekday: 'short', day: 'numeric', month: 'short' }).format(instant);
  const time = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: 'numeric', minute: '2-digit', hour12: true })
    .format(instant)
    .replace(/\s/g, '')
    .toLowerCase();
  return `${day.replace(/^(\w+)\s/, '$1 ')}, ${time}`;
}

/** The visitor's own time zone, or UTC if unknown. */
export const browserTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

/* ---------- The window sentence (used everywhere) ---------- */

/** "Opens 72 hours (3 days) before you land" / "… before your flight departs". Null when there is no fixed window. */
export function windowLabel(card: WindowCard): string | null {
  const h = card.opensHoursBefore;
  if (h === null) return null;
  const days = h % 24 === 0 ? ` (${h / 24} day${h === 24 ? '' : 's'})` : '';
  return `Opens ${h} hours${days} before ${card.anchor === 'arrival' ? 'you land' : 'your flight departs'}`;
}

/** Short extra line for calendar-day windows. */
export function windowDetail(card: WindowCard, placeName: string): string | null {
  if (card.opensHoursBefore === null) return null;
  return card.windowType === 'calendar_days'
    ? `Counted in calendar days: it opens at midnight ${placeName} time on the first allowed day.`
    : `Counted in exact hours from the time ${card.anchor === 'arrival' ? 'you land' : 'your flight departs'}.`;
}

/* ---------- The calculation ---------- */

export interface TripTimes {
  /** Arrival date and time in DESTINATION local time. Time optional. */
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
  /** Local date/time of the opening in the destination's zone. */
  opensLocal: { date: string; time: string };
  /** 24 hours before departure (or before arrival if no departure was given): the "last chance" reminder. */
  lastChanceAt: Date;
  /** true when a time was missing and a safe assumption was used (see `assumption`). */
  approximate: boolean;
  assumption: string | null;
}

/**
 * When does the window open for this trip?
 * Missing times use a SAFE assumption: the latest possible moment (23:59), so the opening
 * shown is never earlier than the real one, and the traveller is never told to file too soon.
 */
export function computeWindow(card: WindowCard, t: TripTimes): WindowResult | null {
  if (card.opensHoursBefore === null) return null;
  const assumptions: string[] = [];

  const arrivalTime = t.arrivalTime || '23:59';
  // The arrival time only matters for exact-hour windows counted from landing.
  if (!t.arrivalTime && card.windowType === 'exact_hours' && card.anchor === 'arrival') {
    assumptions.push('no arrival time given (we assumed late evening)');
  }
  const arrivalAt = zonedToInstant(t.arrivalDate, arrivalTime, card.timezone);

  let departureAt: Date | null = null;
  if (t.departureDate) {
    const tz = t.departureTz || card.timezone;
    departureAt = zonedToInstant(t.departureDate, t.departureTime || '23:59', tz);
    if (!t.departureTime) assumptions.push('no departure time given (we assumed late evening)');
    if (departureAt.getTime() > arrivalAt.getTime()) {
      // A departure after the arrival is a typing mistake: ignore it rather than give wrong times.
      assumptions.push('the departure is after the arrival, so it was ignored');
      departureAt = null;
    }
  }

  let anchorAt: Date;
  if (card.anchor === 'departure') {
    if (departureAt) anchorAt = departureAt;
    else {
      // Departure is always before arrival, so using arrival gives a later (safe) opening.
      anchorAt = arrivalAt;
      assumptions.push('no departure time given (we counted from your arrival instead)');
    }
  } else anchorAt = arrivalAt;

  let opensAt: Date;
  if (card.windowType === 'exact_hours') {
    opensAt = new Date(anchorAt.getTime() - card.opensHoursBefore * 3600_000);
  } else {
    const anchorDay = localParts(anchorAt, card.timezone).date;
    const [y, m, d] = anchorDay.split('-').map(Number) as [number, number, number];
    const first = new Date(Date.UTC(y, m - 1, d - card.opensHoursBefore / 24)).toISOString().slice(0, 10);
    opensAt = zonedToInstant(first, '00:00', card.timezone);
  }

  const lastChanceAt = new Date((departureAt ?? arrivalAt).getTime() - 24 * 3600_000);
  return {
    opensAt,
    opensLocal: localParts(opensAt, card.timezone),
    lastChanceAt,
    approximate: assumptions.length > 0,
    assumption: assumptions.length ? assumptions.join('; ') : null,
  };
}
