/**
 * TRIP CHECKLIST BUILDER
 *
 * Turns a trip (1 to MAX_TRIP_STOPS stops: country + arrival date + nights) into a dated to-do
 * list for one passport (and optional "I also hold" document). No page code:
 * data in, tasks out. The same function feeds the trip planner, the home page
 * preview, the copied text, the calendar file and (later) email reminders.
 *
 * Rules (each country's rule comes from the shared lookup in policy.ts):
 *   eVisa / online permit → "Apply by" arrival − 14 days
 *   visa required         → "Apply by" arrival − 28 days
 *   visa on arrival       → "Buy e-VoA by" arrival − 3 days
 *   check with embassy    → "Contact the embassy by" arrival − 45 days
 *   arrival card          → "File … from" the first day of its filing window
 *   passport validity     → warning if the passport expiry fails the country's rule
 *   onward ticket         → on the arrival date, with the country's onward rule
 *   stay too long         → warning if the nights exceed the allowed stay
 */
import type { Destination } from '../data/schema.ts';
import type { PolicyDestination, PolicyPassport } from './policy.ts';
import { effectiveRule, evaluateDocuments, type Names, type TravelDocument } from './documents.ts';
import { addDays, daysBetween, formatShort, parseDay, toDay } from './dates.ts';
import { STATUS_INFO } from './status.ts';
import { checkValidity } from './validity.ts';
import { computeWindow, formatOpening, placeFor, windowLabel, type WindowResult } from './arrival-window.ts';

/** How many days before arrival each application should be done. */
export const LEAD_DAYS = {
  evisa: 14,
  online_permit: 14,
  visa_required: 28,
  visa_on_arrival: 3,
  check_with_embassy: 45,
} as const;

/** The trip stop limit lives in src/config.ts (MAX_TRIP_STOPS); re-exported here for the planner. */
export { MAX_TRIP_STOPS as MAX_STOPS } from '../config.ts';

/** One stop on the trip, as entered by the user. */
export interface TripStop {
  /** Stable id (survives reordering); used for reminders and calendar entries. */
  id: string;
  destinationId: string;
  /** YYYY-MM-DD */
  arrival: string;
  nights: number;
  /** Landing time, HH:MM in the destination's local time (optional; makes arrival-card times exact). */
  arrivalTime?: string;
  /** When the flight to this stop departs, in local time where you fly FROM (optional; for overnight flights). */
  departureDate?: string;
  departureTime?: string;
  /** Arrival airport (entry point id) for countries with several; default = the destination's default. */
  entryPointId?: string;
  /** "Remind me" for this stop. Saved now; used by email reminders later. */
  remind?: boolean;
}

/** The slice of destination data the planner needs (sent to the browser). */
export type PlannerDestination = PolicyDestination &
  Pick<Destination, 'id' | 'name' | 'mainCity' | 'arrivalCard' | 'entryPoints' | 'defaultEntryPoint' | 'passportValidityMonths' | 'onwardTicket'> & {
    /** true once a human has verified the country-level info (arrival card, validity, tickets). */
    countryVerified: boolean;
  };

export type TaskKind = 'apply' | 'arrival_card' | 'document' | 'warning' | 'info';

export interface ChecklistTask {
  /** Stable id, e.g. "s3f9k:apply". Used as the calendar UID and for reminders. */
  id: string;
  /** YYYY-MM-DD the task is due (or the day it applies to). */
  date: string;
  kind: TaskKind;
  title: string;
  detail: string;
  /** Official link, if there is one. */
  url?: string;
  destinationId: string;
  stopId: string;
  /** false if the underlying rule has not been verified by a human yet. */
  verified: boolean;
  /** true if the due date (dueBy, else date) is already in the past. */
  overdue: boolean;
  /** Last day the task can still be done, when later than `date` (an arrival card can be filed until you land). */
  dueBy?: string;
  /** Exact moment (ISO, UTC) for timed tasks such as an arrival-card window opening. */
  at?: string;
  /** Time zone `at` is shown in (the arrival airport's), and that place's name ("Bali"). */
  timezone?: string;
  zonePlace?: string;
  /** "Last chance" moment: 24 hours before departure (arrival cards). */
  lastChanceAt?: string;
  /** Tasks the traveller can tick off (arrival cards), and whether they have. */
  doneable?: boolean;
  done?: boolean;
}

export interface ChecklistInput {
  passport: PolicyPassport;
  /** "Other visas or residence" documents (checked against each stop's arrival date). */
  documents?: TravelDocument[];
  /** Country names by id (for describing documents), and the Schengen country ids. */
  names?: Names;
  schengen?: Set<string>;
  stops: TripStop[];
  destinations: Record<string, PlannerDestination>;
  /** Passport expiry YYYY-MM-DD, entered once for the trip. Optional. */
  passportExpiry?: string | null;
  /** Today's date (passed in so the function is easy to test). */
  today: Date;
  /** Ids of tasks the traveller ticked "Done". */
  doneTasks?: ReadonlySet<string>;
  /** Time zone the first flight departs from (default: the traveller's own). */
  homeTimeZone?: string;
}

/** A stop that has a known country and a valid date. */
export function isCompleteStop(stop: TripStop, destinations: Record<string, unknown>): boolean {
  return Boolean(destinations[stop.destinationId] && parseDay(stop.arrival) && stop.nights >= 0);
}

/** Build the checklist. Tasks come back sorted by date (then trip order). */
export function buildChecklist(input: ChecklistInput): ChecklistTask[] {
  const { passport, destinations, today } = input;
  const todayIso = toDay(today);
  const tasks: ChecklistTask[] = [];
  const expiry = parseDay(input.passportExpiry ?? null);
  const names = input.names ?? new Map<string, string>();
  const schengen = input.schengen ?? new Set<string>();

  // Complete stops in date order (for "next stop" and overlap checks).
  const order = new Map(input.stops.map((s, i) => [s.id, i]));
  const stops = input.stops
    .filter((s) => isCompleteStop(s, destinations))
    .map((s) => ({ ...s, arrivalDate: parseDay(s.arrival)!, dest: destinations[s.destinationId]! }))
    .sort((a, b) => a.arrivalDate.getTime() - b.arrivalDate.getTime() || order.get(a.id)! - order.get(b.id)!);

  const add = (stopId: string, key: string, task: Omit<ChecklistTask, 'overdue' | 'id' | 'stopId'>) => {
    const id = `${stopId}:${key}`;
    const done = Boolean(task.doneable && input.doneTasks?.has(id));
    tasks.push({ ...task, id, stopId, done, overdue: !done && daysBetween(today, parseDay(task.dueBy ?? task.date)!) < 0 });
  };
  const by = (d: Date) => formatShort(d);
  /**
   * The arrival-card window for a stop. The flight departs from the previous stop's airport
   * (or the traveller's home time zone for the first stop).
   */
  const windowFor = (stop: (typeof stops)[number], index: number) => {
    const place = placeFor(stop.dest, stop.entryPointId);
    const prev = index > 0 ? placeFor(stops[index - 1]!.dest, stops[index - 1]!.entryPointId).entry : null;
    const result = computeWindow(stop.dest.arrivalCard.window, place, {
      arrivalDate: stop.arrival,
      arrivalTime: stop.arrivalTime || null,
      departureDate: stop.departureDate || null,
      departureTime: stop.departureTime || null,
      departureTz: prev ? prev.timezone : (input.homeTimeZone ?? null),
    });
    return { place, result, text: result ? formatOpening(result, place, prev?.city) : null };
  };
  /** Task fields for a timed arrival-card task. */
  const timed = (w: WindowResult | null, zonePlace: string) =>
    w ? { at: w.opensAt.toISOString(), timezone: w.displayTz, zonePlace, lastChanceAt: w.lastChanceAt.toISOString() } : {};
  /** Small print after the window sentence: assumptions and what is still to be confirmed. */
  const caveats = (w: WindowResult | null) =>
    w ? `${w.approximate ? ` Approximate: ${w.assumption}. Add your flight times for the exact moment.` : ''}${w.toConfirm.length ? ` ${w.toConfirm.join('. ')}.` : ''}` : '';

  stops.forEach((stop, index) => {
    const { dest, arrivalDate, nights } = stop;
    const ev = evaluateDocuments({ dest, passport, documents: input.documents ?? [], arrival: toDay(arrivalDate), today: todayIso, names, schengen });
    const departureDate = addDays(arrivalDate, nights);
    const arrival = toDay(arrivalDate);
    const countryVerified = dest.countryVerified;

    // Documents entered that don't count here (expired before arrival, too short, wrong type).
    // Only problems you can act on (not "this document has nothing to do with this country").
    // (None when another document already changed the result.)
    const actionable = ev.changedBy ? [] : ev.notApplied.filter((n) => n.code === 'expired' || n.code === 'too_short' || n.code === 'wrong_type');
    for (const [i, p] of actionable.entries()) {
      add(stop.id, `doc-problem-${i}`, {
        date: toDay(addDays(arrivalDate, -30)),
        kind: 'warning',
        title: `Your ${p.label} doesn't count for ${dest.name}`,
        detail: p.reason,
        destinationId: dest.id,
        verified: false,
      });
    }

    // RETURNING RESIDENT: resident rules instead of tourist rules.
    if (ev.resident) {
      const rr = ev.resident.rule;
      add(stop.id, 'resident', {
        date: toDay(addDays(arrivalDate, -30)),
        kind: 'document',
        title: `Returning resident: check your re-entry permit`,
        detail: `Because of your ${ev.resident.document}: ${rr.actionText} ${rr.reEntryPermit}`,
        url: rr.sourceUrl,
        destinationId: dest.id,
        verified: rr.verified,
      });
      if (dest.arrivalCard.officialUrl) {
        const win = windowFor(stop, index);
        const w = win.result;
        add(stop.id, 'arrival-card', {
          date: w ? w.opensLocal.date : toDay(addDays(arrivalDate, -3)),
          dueBy: arrival,
          ...timed(w, win.place.entry.city),
          kind: 'arrival_card',
          title: `Arrival card for residents: ${dest.arrivalCard.name}`,
          detail: `${rr.arrivalCard}${win.text ? ` You can file from ${win.text}.` : ''}${caveats(w)}`,
          url: dest.arrivalCard.officialUrl,
          destinationId: dest.id,
          verified: rr.verified,
          doneable: true,
        });
      }
      add(stop.id, 'carry-permit', {
        date: arrival,
        kind: 'document',
        title: 'Carry your residence card and passport',
        detail: `Immigration will ask to see your physical ${ev.resident.document}.`,
        destinationId: dest.id,
        verified: true,
      });
      return;
    }

    const rule = effectiveRule(ev)!;
    const noun = STATUS_INFO[rule.status].applyNoun;

    // A document made the difference: say which, and to carry it.
    if (ev.applied && ev.changedBy) {
      const until = parseDay(ev.changedBy.validUntil)!;
      add(stop.id, 'carry-document', {
        date: arrival,
        kind: 'document',
        title: `Carry your ${ev.changedBy.label} (valid until ${by(until)} ${until.getUTCFullYear()})`,
        detail: `It is what makes you eligible: ${ev.applied.concession.effect.actionText} Carry the physical visa or card: airlines and border officers will check it.${ev.changedBy.conditions.length ? ` Conditions: ${ev.changedBy.conditions.join('; ')}.` : ''}`,
        url: ev.applied.concession.sourceUrl,
        destinationId: dest.id,
        verified: ev.applied.concession.verified,
      });
      // Expires during the stay: the rule may only cover entry, and leaving/extending can be a problem.
      if (until.getTime() < departureDate.getTime()) {
        add(stop.id, 'doc-expires', {
          date: arrival,
          kind: 'warning',
          title: `Your ${ev.changedBy.label} expires during your stay in ${dest.name}`,
          detail: `It expires on ${by(until)}, before you leave on ${by(departureDate)}. Check with the official source whether it must be valid for your whole stay.`,
          url: ev.applied.concession.sourceUrl,
          destinationId: dest.id,
          verified: false,
        });
      }
    }

    // Not confirmed yet for this passport.
    if (rule.needsCheck) {
      add(stop.id, 'needs-check', {
        date: toDay(addDays(arrivalDate, -45)),
        kind: 'warning',
        title: 'Confirm the visa rule for your passport',
        detail: `We have not confirmed the ${dest.name} rule for your passport yet. Check the official source before you book.`,
        url: rule.sourceUrl,
        destinationId: dest.id,
        verified: false,
      });
    }

    // Visa / eVisa / permit / e-VoA / embassy.
    if (rule.status === 'evisa' || rule.status === 'online_permit' || rule.status === 'visa_required') {
      const due = addDays(arrivalDate, -LEAD_DAYS[rule.status]);
      add(stop.id, 'apply', {
        date: toDay(due),
        kind: 'apply',
        title: `Apply for your ${noun} by ${by(due)}`,
        detail: `${rule.actionText} Processing can take longer than expected, so don't leave it late.`,
        url: rule.applyUrl ?? rule.sourceUrl,
        destinationId: dest.id,
        verified: rule.verified,
      });
    } else if (rule.status === 'visa_on_arrival') {
      const due = addDays(arrivalDate, -LEAD_DAYS.visa_on_arrival);
      add(stop.id, 'apply', {
        date: toDay(due),
        kind: 'apply',
        title: `Buy your e-VoA by ${by(due)}`,
        detail: `${rule.actionText} Buying it online first saves queueing at the airport.`,
        url: rule.applyUrl ?? rule.sourceUrl,
        destinationId: dest.id,
        verified: rule.verified,
      });
    } else if (rule.status === 'check_with_embassy') {
      const due = addDays(arrivalDate, -LEAD_DAYS.check_with_embassy);
      add(stop.id, 'apply', {
        date: toDay(due),
        kind: 'apply',
        title: `Contact the embassy by ${by(due)}`,
        detail: rule.actionText,
        url: rule.applyUrl ?? rule.sourceUrl,
        destinationId: dest.id,
        verified: false,
      });
    }

    // Temporary rule ending before or during the stay.
    if (rule.expiresOn && rule.expiresOn < toDay(departureDate)) {
      add(stop.id, 'rule-ends', {
        date: toDay(addDays(arrivalDate, -30)),
        kind: 'warning',
        title: `The rule for your passport ends on ${by(parseDay(rule.expiresOn)!)}`,
        detail: `"${rule.matched.label}" ends before you leave ${dest.name}. Check whether it has been extended.`,
        url: rule.sourceUrl,
        destinationId: dest.id,
        verified: rule.verified,
      });
    }

    // Arrival card: exact opening time in destination time (see arrival-window.ts).
    const card = dest.arrivalCard;
    if (card.officialUrl) {
      const win = windowFor(stop, index);
      const w = win.result;
      const label = windowLabel(card.window);
      add(stop.id, 'arrival-card', {
        date: w ? w.opensLocal.date : toDay(addDays(arrivalDate, -3)),
        dueBy: arrival,
        kind: 'arrival_card',
        title: !card.required
          ? `Optional: register on ${card.name}`
          : w
            ? `You can file the ${card.name} from ${win.text}`
            : `File the ${card.name}: any time before you fly`,
        detail: `${label ? `${label}.` : 'Fill it in any time before you fly.'}${caveats(w)} ${card.notes} Use only the official site; look-alike sites charge fees.`.replace(/\s+/g, ' ').trim(),
        url: card.officialUrl,
        destinationId: dest.id,
        verified: countryVerified && card.verified,
        ...timed(w, win.place.entry.city),
        doneable: true,
      });
    }

    // Onward ticket, on the arrival date.
    if (dest.onwardTicket.rule !== 'not_required') {
      const next = stops[index + 1];
      const what = next ? `your ticket to ${next.dest.name}` : 'your return or onward ticket';
      add(stop.id, 'onward', {
        date: arrival,
        kind: 'document',
        title: `Carry ${what}`,
        detail: `${dest.onwardTicket.rule === 'required' ? 'Required: ' : 'You may be asked for it: '}${dest.onwardTicket.notes}`,
        destinationId: dest.id,
        verified: countryVerified,
      });
    }

    // Stay longer than allowed? (N nights = N + 1 calendar days in the country.)
    if (rule.maxStayDays !== null && nights + 1 > rule.maxStayDays) {
      add(stop.id, 'too-long', {
        date: arrival,
        kind: 'warning',
        title: `Stay is longer than the ${rule.maxStayDays} days allowed`,
        detail: `You plan ${nights} nights (${nights + 1} days) in ${dest.name}, but the limit is ${rule.maxStayDays} days. Shorten the stay or arrange a visa or extension.`,
        url: rule.sourceUrl,
        destinationId: dest.id,
        verified: rule.verified,
      });
    }

    // Overlapping with the next stop.
    const next = stops[index + 1];
    if (next && next.arrivalDate.getTime() < departureDate.getTime()) {
      add(stop.id, 'overlap', {
        date: toDay(next.arrivalDate),
        kind: 'warning',
        title: `Dates overlap with ${next.dest.name}`,
        detail: `You leave ${dest.name} on ${by(departureDate)} but arrive in ${next.dest.name} on ${by(next.arrivalDate)}. Check your dates.`,
        destinationId: dest.id,
        verified: true,
      });
    }

    // Passport validity (only if the expiry date was entered).
    if (expiry) {
      const result = checkValidity(dest.passportValidityMonths, arrivalDate, expiry, departureDate);
      if (result.level !== 'pass') {
        add(stop.id, 'passport', {
          date: arrival,
          kind: 'warning',
          title: result.level === 'fail' ? 'Passport may not be accepted' : result.title,
          detail: result.detail,
          destinationId: dest.id,
          verified: countryVerified,
        });
      }
    }
  });

  // No expiry entered: remind the traveller to check it well before the trip.
  if (!expiry && stops.length > 0) {
    const first = stops[0]!;
    // Something you can do right away, so it is never shown as overdue: today at the latest.
    const due = addDays(first.arrivalDate, -60);
    add(first.id, 'check-expiry', {
      date: toDay(due < today ? today : due),
      kind: 'document',
      title: 'Check your passport expiry date',
      detail: 'Some countries need 6 months of validity from arrival. Add your expiry date to check every stop.',
      destinationId: first.dest.id,
      verified: true,
    });
  }

  const stopRank = new Map(stops.map((s, i) => [s.id, i]));
  return tasks.sort((a, b) => a.date.localeCompare(b.date) || stopRank.get(a.stopId)! - stopRank.get(b.stopId)!);
}

/** Plain-text version for the "Copy checklist" button. */
export function checklistToText(
  tasks: ChecklistTask[],
  stops: TripStop[],
  destinations: Record<string, PlannerDestination>,
  passportName: string,
): string {
  const lines = [`Trip checklist (${passportName} passport), from EntryReady Asia`, ''];
  const stopName = new Map(stops.map((s) => [s.id, destinations[s.destinationId]?.mainCity ?? '']));
  for (const t of tasks) {
    const flags = [t.overdue ? 'OVERDUE' : '', t.verified ? '' : 'NOT YET VERIFIED'].filter(Boolean);
    lines.push(`${t.done ? '☑' : '☐'} ${formatShort(parseDay(t.date)!)} · ${stopName.get(t.stopId)}: ${t.title}${t.done ? ' [DONE]' : ''}${flags.length ? ` [${flags.join(', ')}]` : ''}`);
    lines.push(`   ${t.detail}`);
    if (t.url) lines.push(`   Official link: ${t.url}`);
    lines.push('');
  }
  lines.push('Independent guide, not a government service. Confirm with official sources and your airline.');
  return lines.join('\n');
}
