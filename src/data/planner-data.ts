/**
 * The slice of data the trip planner needs in the browser (home-page preview
 * and /trip-planner/). Kept small: no customs text, sources etc.
 */
import type { PlannerDestination } from '../lib/checklist.ts';
import { pairPath, type SiteData } from './load.ts';

export interface PlannerData {
  passports: { id: string; name: string }[];
  destinations: Record<string, PlannerDestination>;
}

export function buildPlannerData({ passports, destinations }: SiteData): PlannerData {
  return {
    passports: passports.map((p) => ({ id: p.id, name: p.name })),
    destinations: Object.fromEntries(
      destinations.map((d) => [
        d.id,
        {
          id: d.id,
          name: d.name,
          mainCity: d.mainCity,
          arrivalCard: d.arrivalCard,
          passportValidityMonths: d.passportValidityMonths,
          onwardTicket: d.onwardTicket,
          rules: d.rules,
          paths: Object.fromEntries(passports.map((p) => [p.id, pairPath(p, d)])),
          countryVerified: d.lastVerified !== null,
        },
      ]),
    ),
  };
}

/** Safe JSON for a <script type="application/json"> tag ("<" escaped so it can't close the tag). */
export function toScriptJson(value: unknown): string {
  return JSON.stringify(value).replace(/</g, '\\u003c');
}
