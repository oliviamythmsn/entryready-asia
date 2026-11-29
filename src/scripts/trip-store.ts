/**
 * Saves the trip in the browser (localStorage key "entryready:trip").
 * Version 2 format; older saved trips (version 1: { expiry, stops }) are upgraded.
 * The passport is saved separately (passport-store.ts) because the home page shares it.
 */
import type { TripStop } from '../lib/checklist.ts';
import { MAX_TRIP_STOPS } from '../config.ts';
import { DEFAULT_REMINDERS, type ReminderSettings } from '../lib/reminders.ts';

const KEY = 'entryready:trip';

export interface SavedTrip {
  version: 2;
  stops: TripStop[];
  passportExpiry: string;
  reminders: ReminderSettings;
  /** Checklist task ids ticked "Done" (arrival cards). */
  doneTasks: string[];
}

export const emptyTrip = (): SavedTrip => ({
  version: 2,
  stops: [],
  passportExpiry: '',
  reminders: { ...DEFAULT_REMINDERS },
  doneTasks: [],
});

/** Short random id for a stop. */
export const newStopId = () => `s${Math.random().toString(36).slice(2, 8)}`;

/** "HH:MM" or "" (anything else is dropped). */
const clock = (v: unknown) => (/^([01]\d|2[0-3]):[0-5]\d$/.test(String(v ?? '')) ? String(v) : '');

export function loadTrip(): SavedTrip {
  let raw: unknown;
  try {
    raw = JSON.parse(localStorage.getItem(KEY) ?? 'null');
  } catch {
    return emptyTrip();
  }
  if (!raw || typeof raw !== 'object') return emptyTrip();
  const t = raw as Partial<SavedTrip> & { expiry?: string };
  const stops = Array.isArray(t.stops) ? t.stops : [];
  return {
    version: 2,
    stops: stops
      .filter((s) => s && typeof s === 'object')
      .slice(0, MAX_TRIP_STOPS)
      .map((s) => ({
        id: typeof s.id === 'string' ? s.id : newStopId(),
        destinationId: String(s.destinationId ?? ''),
        arrival: String(s.arrival ?? ''),
        nights: Number.isFinite(Number(s.nights)) ? Math.max(0, Math.round(Number(s.nights))) : 0,
        arrivalTime: clock(s.arrivalTime),
        departureDate: /^\d{4}-\d{2}-\d{2}$/.test(String(s.departureDate ?? '')) ? String(s.departureDate) : '',
        departureTime: clock(s.departureTime),
        ...(typeof s.entryPointId === 'string' && /^[a-z0-9-]{1,20}$/.test(s.entryPointId) ? { entryPointId: s.entryPointId } : {}),
        remind: Boolean(s.remind),
      })),
    passportExpiry: String(t.passportExpiry ?? t.expiry ?? ''),
    reminders: { ...DEFAULT_REMINDERS, ...(t.reminders ?? {}) },
    doneTasks: Array.isArray(t.doneTasks) ? t.doneTasks.filter((x): x is string => typeof x === 'string').slice(0, 100) : [],
  };
}

export function saveTrip(trip: SavedTrip) {
  try {
    localStorage.setItem(KEY, JSON.stringify(trip));
  } catch {
    /* storage unavailable: the trip just isn't remembered */
  }
}

export function clearTrip() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}

/**
 * "Add to my trip": adds a stop for a country (with the arrival date if known).
 * Does nothing if the trip already has that country on that date. Returns the new stop count
 * and whether anything was added. Max MAX_TRIP_STOPS stops.
 */
export function addStopToTrip(destinationId: string, arrival: string, entryPointId?: string): { added: boolean; count: number; full: boolean } {
  const trip = loadTrip();
  if (trip.stops.some((s) => s.destinationId === destinationId && s.arrival === arrival)) {
    return { added: false, count: trip.stops.length, full: false };
  }
  if (trip.stops.length >= MAX_TRIP_STOPS) return { added: false, count: trip.stops.length, full: true };
  trip.stops.push({ id: newStopId(), destinationId, arrival, nights: 4, remind: false, ...(entryPointId ? { entryPointId } : {}) });
  saveTrip(trip);
  return { added: true, count: trip.stops.length, full: false };
}
