/**
 * THE TRAVELLER'S JOURNEY for one passport at one country: what to do, and when.
 * Used by the country page (answer card + timeline) at build time without a date,
 * and in the browser once the traveller gives an arrival date. Pure functions.
 *
 * Text comes back as small "segments" so bold dates/numbers can be shown without HTML:
 *   [{ text: 'Apply for your eVisa by ' }, { text: 'Mon 1 Dec', strong: true }, { text: '.' }]
 */
import type { Status } from '../data/schema.ts';
import { LEAD_DAYS } from './checklist.ts';
import { addDays, parseDay } from './dates.ts';
import { computeWindow, placeFor, type ArrivalWindowSpec, type EntryPoint } from './arrival-window.ts';
import { linkDomain } from './links.ts';
import { STATUS_INFO } from './status.ts';

export interface Segment {
  text: string;
  strong?: boolean;
}

export interface JourneyRule {
  status: Status;
  maxStayDays: number | null;
  sourceUrl: string;
  applyUrl?: string | null;
}

export interface JourneyDest {
  id: string;
  name: string;
  passportValidityMonths: number;
  onwardTicket: { rule: 'required' | 'may_be_asked' | 'not_required' };
  entryPoints: EntryPoint[];
  defaultEntryPoint: string;
  arrivalCard: { required: boolean; name: string; officialUrl: string | null; window: ArrivalWindowSpec | null };
}

export interface Step {
  key: 'visa' | 'card' | 'passport' | 'onward';
  parts: Segment[];
}

/** Statuses that need an application before travel. */
export const APPLY_BEFORE: Status[] = ['evisa', 'online_permit', 'visa_required', 'check_with_embassy'];

/** "Mon 1 Dec" (always the calendar date given, no time zones involved). */
export const shortDay = (d: Date) => d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).replace(',', '');
/** "1 Dec 2027" */
const longDay = (d: Date) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

/** Plain amount of time: 14 → "2 weeks", 28 → "4 weeks", 3 → "3 days". */
export function leadText(days: number): string {
  return days % 7 === 0 ? `${days / 7} week${days === 7 ? '' : 's'}` : `${days} days`;
}

/** The date to apply by, or null when nothing needs applying for. */
export function applyBy(rule: JourneyRule, arrival: string | null): Date | null {
  if (!APPLY_BEFORE.includes(rule.status) && !(rule.status === 'visa_on_arrival' && rule.applyUrl)) return null;
  const d = parseDay(arrival ?? '');
  return d ? addDays(d, -LEAD_DAYS[rule.status as keyof typeof LEAD_DAYS]) : null;
}

/** When the arrival card opens for this arrival date, as a calendar date in the arrival airport's time. */
export function cardOpens(dest: JourneyDest, arrival: string | null, entryPointId?: string | null): Date | null {
  const w = dest.arrivalCard.window;
  if (!w || !parseDay(arrival ?? '')) return null;
  const place = placeFor(dest, entryPointId);
  const r = computeWindow(w, place, { arrivalDate: arrival! });
  return r ? parseDay(r.opensLocal.date) : null;
}

/** "3 days" / "72 hours" for a window, or null. */
export function windowSpan(w: ArrivalWindowSpec | null): string | null {
  if (!w) return null;
  return w.type === 'calendar_days' ? `${w.days} day${w.days === 1 ? '' : 's'}` : `${w.hours} hours`;
}

/** Up to 3 dated things to do, most important first. */
export function answerSteps(rule: JourneyRule, dest: JourneyDest, arrival: string | null, entryPointId?: string | null): Step[] {
  const steps: Step[] = [];
  const noun = STATUS_INFO[rule.status].applyNoun;
  const arr = parseDay(arrival ?? '');

  // 1. Visa / eVisa / permit.
  if (APPLY_BEFORE.includes(rule.status)) {
    const by = applyBy(rule, arrival);
    const lead = LEAD_DAYS[rule.status as keyof typeof LEAD_DAYS];
    const verb = rule.status === 'check_with_embassy' ? 'Contact the embassy' : `Apply for your ${noun}`;
    steps.push({
      key: 'visa',
      parts: by ? [{ text: `${verb} by ` }, { text: shortDay(by), strong: true }, { text: '.' }] : [{ text: `${verb} at least ` }, { text: leadText(lead), strong: true }, { text: ' before you travel.' }],
    });
  } else if (rule.status === 'visa_on_arrival') {
    const by = applyBy(rule, arrival);
    steps.push({
      key: 'visa',
      parts: rule.applyUrl
        ? by
          ? [{ text: 'Buy your e-VoA online by ' }, { text: shortDay(by), strong: true }, { text: ', or get the visa when you land.' }]
          : [{ text: 'Buy your e-VoA online a few days ahead, or get the visa when you land.' }]
        : [{ text: 'Get your visa at the airport when you land. Have the fee ready.' }],
    });
  }

  // 2. Arrival card.
  const card = dest.arrivalCard;
  if (card.officialUrl) {
    const opens = cardOpens(dest, arrival, entryPointId);
    const span = windowSpan(card.window);
    const what = card.required ? `File the ${card.name}` : `Optional: register on ${card.name}`;
    steps.push({
      key: 'card',
      parts: opens
        ? [{ text: `${what} from ` }, { text: shortDay(opens), strong: true }, { text: '.' }]
        : span
          ? [{ text: `${what} in the ` }, { text: span, strong: true }, { text: ' before you land.' }]
          : [{ text: `${what}: fill it in any time before you fly.` }],
    });
  }

  // 3. Passport validity.
  const months = dest.passportValidityMonths;
  if (months > 0) {
    if (arr) {
      const until = new Date(arr);
      until.setUTCMonth(until.getUTCMonth() + months);
      steps.push({ key: 'passport', parts: [{ text: 'Check your passport is valid until at least ' }, { text: longDay(until), strong: true }, { text: '.' }] });
    } else {
      steps.push({ key: 'passport', parts: [{ text: 'Check your passport has ' }, { text: `${months} months`, strong: true }, { text: ' left when you arrive.' }] });
    }
  } else {
    steps.push({ key: 'passport', parts: [{ text: 'Check your passport is valid for your ' }, { text: 'whole stay', strong: true }, { text: '.' }] });
  }

  // 4. Onward ticket, if there is still room.
  if (dest.onwardTicket.rule === 'required') {
    steps.push({ key: 'onward', parts: [{ text: 'Carry a ' }, { text: 'return or onward ticket', strong: true }, { text: '.' }] });
  }
  return steps.slice(0, 3);
}

/** The ONE most important official link for the answer card. */
export function primaryLink(rule: JourneyRule, dest: JourneyDest): { url: string; text: string } {
  if (APPLY_BEFORE.includes(rule.status)) {
    return rule.applyUrl
      ? { url: rule.applyUrl, text: `Apply on ${linkDomain(rule.applyUrl)}` }
      : { url: rule.sourceUrl, text: `Official visa information: ${linkDomain(rule.sourceUrl)}` };
  }
  if (rule.status === 'visa_on_arrival' && rule.applyUrl) return { url: rule.applyUrl, text: `Buy the e-VoA on ${linkDomain(rule.applyUrl)}` };
  const card = dest.arrivalCard;
  if (card.officialUrl && card.required) return { url: card.officialUrl, text: `File the arrival card on ${linkDomain(card.officialUrl)} (free)` };
  return { url: rule.sourceUrl, text: `Official source: ${linkDomain(rule.sourceUrl)}` };
}

/** Heading for the arrival-card stage of the timeline: "3 days before", "72 hours before", "Before you fly". */
export function cardStageTitle(w: ArrivalWindowSpec | null): string {
  const span = windowSpan(w);
  return span ? `${span[0]!.toUpperCase()}${span.slice(1)} before` : 'Before you fly';
}

/** Arrival date saved on this device (localStorage "entryready:arrive"), shared by home and country pages. */
export const ARRIVE_KEY = 'entryready:arrive';
