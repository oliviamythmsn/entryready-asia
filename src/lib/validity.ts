/**
 * Passport validity check, shared by the country-page checker and the trip planner.
 */
import { addMonths, daysBetween, formatDay } from './dates.ts';

export type ValidityLevel = 'pass' | 'warning' | 'fail';

export interface ValidityResult {
  level: ValidityLevel;
  /** Short headline, e.g. "Passport valid long enough". */
  title: string;
  /** Explanation with dates. */
  detail: string;
  /** The date the passport must still be valid on. */
  mustBeValidUntil: Date;
}

/** If the passport expires within this many days AFTER the required date, we still warn. */
const CLOSE_CALL_DAYS = 30;

/**
 * @param months       Country rule: valid this many months after arrival (0 = for the whole stay).
 * @param arrival      Arrival date.
 * @param expiry       Passport expiry date.
 * @param departure    Departure date (optional; used when months = 0).
 */
export function checkValidity(
  months: number,
  arrival: Date,
  expiry: Date,
  departure: Date | null = null,
): ValidityResult {
  // Work out the date the passport must still be valid on.
  let mustBeValidUntil: Date;
  let ruleText: string;
  if (months > 0) {
    mustBeValidUntil = addMonths(arrival, months);
    ruleText = `at least ${months} months from arrival (until ${formatDay(mustBeValidUntil)})`;
  } else {
    mustBeValidUntil = departure ?? arrival;
    ruleText = departure
      ? `for your whole stay (until ${formatDay(departure)})`
      : 'for your whole stay';
  }

  if (expiry.getTime() < mustBeValidUntil.getTime()) {
    return {
      level: 'fail',
      title: 'Passport may not be accepted',
      detail: `Your passport must be valid ${ruleText}, but it expires on ${formatDay(expiry)}. Renew it before you travel.`,
      mustBeValidUntil,
    };
  }

  const spare = daysBetween(mustBeValidUntil, expiry);
  if (months === 0 && !departure) {
    return {
      level: 'warning',
      title: 'Check against your departure date',
      detail: `Your passport is valid on arrival. It must stay valid ${ruleText}: make sure ${formatDay(expiry)} is after the day you leave. Many airlines also expect 6 months' validity.`,
      mustBeValidUntil,
    };
  }
  if (spare < CLOSE_CALL_DAYS) {
    return {
      level: 'warning',
      title: 'Only just valid enough',
      detail: `Your passport meets the rule (${ruleText}) with only ${spare} day(s) to spare. Delays or a longer stay could make it fail. Consider renewing.`,
      mustBeValidUntil,
    };
  }
  return {
    level: 'pass',
    title: 'Passport valid long enough',
    detail: `The rule is ${ruleText}. Your passport expires on ${formatDay(expiry)}, so it meets this rule.`,
    mustBeValidUntil,
  };
}
