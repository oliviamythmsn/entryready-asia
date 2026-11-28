/**
 * TRIP CHECKLIST BUILDER
 *
 * Turns a list of trip stops (country + arrival date + nights) into a dated
 * to-do list for one passport. It has no page code at all: it only takes data
 * in and gives tasks out. That is so it can be reused later for email
 * reminders (e.g. a scheduled job that reads saved trips and emails the
 * tasks due today).
 */
import type { Destination } from '../data/schema.ts';
import { resolveRule, type PolicyDestination, type PolicyPassport } from './policy.ts';
import { addDays, daysBetween, formatDay, parseDay, toDay } from './dates.ts';
import { NEEDS_APPLICATION, STATUS_INFO } from './status.ts';
import { checkValidity } from './validity.ts';

/** How many days before arrival to START an application, by status. */
export const APPLY_LEAD_DAYS = {
  evisa: 14,
  online_permit: 14,
  visa_required: 30,
  check_with_embassy: 45,
} as const;

/** One stop on the trip, as entered by the user. */
export interface TripStop {
  destinationId: string;
  /** YYYY-MM-DD */
  arrival: string;
  nights: number;
}

/** The slice of destination data the planner needs (kept small so it can be sent to the browser). */
export type PlannerDestination = PolicyDestination &
  Pick<Destination, 'id' | 'name' | 'mainCity' | 'arrivalCard' | 'passportValidityMonths' | 'onwardTicket'> & {
    /** true once a human has verified the country-level info (arrival card, validity, tickets). */
    countryVerified: boolean;
  };

export type TaskKind = 'apply' | 'arrival_card' | 'document' | 'warning';

export interface ChecklistTask {
  /** YYYY-MM-DD the task is due (or the day it applies to). */
  date: string;
  kind: TaskKind;
  title: string;
  detail: string;
  /** Official link, if there is one. */
  url?: string;
  /** Destination this task is about. */
  destinationId: string;
  /** false if the underlying rule has not been verified by a human yet. */
  verified: boolean;
  /** true if the due date is already in the past. */
  overdue: boolean;
}

export interface ChecklistInput {
  /** The traveller's passport (the rule for each stop is looked up from it). */
  passport: PolicyPassport;
  stops: TripStop[];
  destinations: Record<string, PlannerDestination>;
  /** Passport expiry YYYY-MM-DD, optional. */
  passportExpiry?: string | null;
  /** Today's date (passed in so the function is easy to test). */
  today: Date;
}

/** Build the checklist. Tasks come back sorted by date. */
export function buildChecklist(input: ChecklistInput): ChecklistTask[] {
  const { passport, destinations, today } = input;
  const tasks: ChecklistTask[] = [];
  const expiry = parseDay(input.passportExpiry ?? null);

  // Only keep complete stops, in date order.
  const stops = input.stops
    .map((s) => ({ ...s, arrivalDate: parseDay(s.arrival), dest: destinations[s.destinationId] }))
    .filter((s): s is typeof s & { arrivalDate: Date; dest: PlannerDestination } =>
      Boolean(s.arrivalDate && s.dest && s.nights >= 0),
    )
    .sort((a, b) => a.arrivalDate.getTime() - b.arrivalDate.getTime());

  const add = (task: Omit<ChecklistTask, 'overdue'>) => {
    tasks.push({ ...task, overdue: daysBetween(today, parseDay(task.date)!) < 0 });
  };

  stops.forEach((stop, index) => {
    const { dest, arrivalDate, nights } = stop;
    const rule = resolveRule(dest, passport, toDay(today));
    const departureDate = addDays(arrivalDate, nights);
    const verified = rule.verified;
    const arrival = toDay(arrivalDate);
    const status = STATUS_INFO[rule.status];

    // 0. Rule not confirmed yet for this passport.
    if (rule.needsCheck) {
      add({
        date: toDay(addDays(arrivalDate, -45)),
        kind: 'warning',
        title: `${dest.name}: confirm the visa rule for your passport`,
        detail: `We have not confirmed the rule for your passport yet. Check the official source before you book.`,
        url: rule.sourceUrl,
        destinationId: dest.id,
        verified: false,
      });
    }

    // 1. Visa / eVisa / online permit application (or contact the embassy).
    if ((NEEDS_APPLICATION as string[]).includes(rule.status)) {
      const lead = APPLY_LEAD_DAYS[rule.status as keyof typeof APPLY_LEAD_DAYS];
      add({
        date: toDay(addDays(arrivalDate, -lead)),
        kind: 'apply',
        title: `${dest.name}: apply for your ${status.applyNoun}`,
        detail: `${rule.actionText} Start at least ${lead} days before you arrive on ${formatDay(arrivalDate)}, since processing can take longer than expected.`,
        url: rule.sourceUrl,
        destinationId: dest.id,
        verified,
      });
    }

    // 2. Arrival card.
    const card = dest.arrivalCard;
    if (card.required && card.officialUrl) {
      const windowDays = card.fileWindowDays ?? 3;
      add({
        date: toDay(addDays(arrivalDate, -(windowDays - 1))),
        kind: 'arrival_card',
        title: `${dest.name}: file the ${card.name}`,
        detail: `${card.windowText} Use only the official site; look-alike sites charge fees.`,
        url: card.officialUrl,
        destinationId: dest.id,
        verified: verified && dest.countryVerified,
      });
    } else if (card.officialUrl) {
      add({
        date: toDay(addDays(arrivalDate, -3)),
        kind: 'arrival_card',
        title: `${dest.name}: optional, register on ${card.name}`,
        detail: card.windowText,
        url: card.officialUrl,
        destinationId: dest.id,
        verified: verified && dest.countryVerified,
      });
    }

    // 3. Onward ticket and documents to carry.
    if (dest.onwardTicket.rule !== 'not_required') {
      const next = stops[index + 1];
      const onward = next ? `your ticket to ${next.dest.name}` : 'your return or onward ticket';
      add({
        date: arrival,
        kind: 'document',
        title: `${dest.name}: carry ${onward}`,
        detail: dest.onwardTicket.notes,
        destinationId: dest.id,
        verified: verified && dest.countryVerified,
      });
    }

    // 4. Stay too long?
    // Counting the arrival day, N nights = N + 1 calendar days in the country.
    if (rule.maxStayDays !== null && nights + 1 > rule.maxStayDays) {
      add({
        date: arrival,
        kind: 'warning',
        title: `${dest.name}: stay is longer than allowed`,
        detail: `You plan ${nights} nights (${nights + 1} days), but the limit is ${rule.maxStayDays} days. Shorten the stay or arrange a visa or extension.`,
        url: rule.sourceUrl,
        destinationId: dest.id,
        verified,
      });
    }

    // 5. Overlapping stops (arrive at the next stop before leaving this one).
    const next = stops[index + 1];
    if (next && next.arrivalDate.getTime() < departureDate.getTime()) {
      add({
        date: toDay(next.arrivalDate),
        kind: 'warning',
        title: `Dates overlap: ${dest.name} and ${next.dest.name}`,
        detail: `You leave ${dest.name} on ${formatDay(departureDate)} but arrive in ${next.dest.name} on ${formatDay(next.arrivalDate)}. Check your dates.`,
        destinationId: dest.id,
        verified: true,
      });
    }

    // 6. Passport validity (only if the user gave an expiry date).
    if (expiry) {
      const result = checkValidity(dest.passportValidityMonths, arrivalDate, expiry, departureDate);
      if (result.level !== 'pass') {
        add({
          date: arrival,
          kind: 'warning',
          title: `${dest.name}: ${result.title.toLowerCase()}`,
          detail: result.detail,
          destinationId: dest.id,
          verified: dest.countryVerified,
        });
      }
    }
  });

  // No expiry entered: remind the user to check it well before the trip.
  if (!expiry && stops.length > 0) {
    const first = stops[0]!;
    add({
      date: toDay(addDays(first.arrivalDate, -60)),
      kind: 'document',
      title: 'Check your passport expiry date',
      detail:
        'Some countries need 6 months of validity from arrival. Add your expiry date in the trip planner to check every stop.',
      destinationId: first.dest.id,
      verified: true,
    });
  }

  return tasks.sort((a, b) => a.date.localeCompare(b.date));
}

/** Plain-text version for the "Copy checklist" button. */
export function checklistToText(tasks: ChecklistTask[], passportName: string): string {
  const lines = [`Trip checklist (${passportName} passport), from EntryReady Asia`, ''];
  for (const t of tasks) {
    const date = formatDay(parseDay(t.date)!);
    const flags = [t.overdue ? 'OVERDUE' : '', t.verified ? '' : 'NOT YET VERIFIED'].filter(Boolean);
    lines.push(`☐ ${date}: ${t.title}${flags.length ? ` [${flags.join(', ')}]` : ''}`);
    lines.push(`   ${t.detail}`);
    if (t.url) lines.push(`   Official link: ${t.url}`);
    lines.push('');
  }
  lines.push('Independent guide, not a government service. Confirm with official sources and your airline.');
  return lines.join('\n');
}
