/**
 * The compact data sent to the browser for the home page, the passport picker
 * and the trip planner: the passport list plus each destination's policy lists.
 * The browser works out each answer itself with src/lib/policy.ts, so we send
 * ~10 policies instead of 2,000+ pre-computed rules.
 */
import type { PlannerDestination } from '../lib/checklist.ts';
import type { Passport } from './schema.ts';
import type { SiteData } from './load.ts';

export type ClientPassport = Pick<Passport, 'id' | 'name' | 'slug' | 'commonAliases' | 'groups' | 'kind' | 'region'> & {
  holderLabel?: string;
};

export interface ClientData {
  /** Build date (YYYY-MM-DD) – temporary rules are judged against the visitor's own date in the browser. */
  builtOn: string;
  passports: ClientPassport[];
  destinations: Record<string, PlannerDestination>;
}

export function buildClientData({ passports, destinations }: SiteData): ClientData {
  return {
    builtOn: new Date().toISOString().slice(0, 10),
    passports: passports.map((p) => ({
      id: p.id,
      name: p.name,
      slug: p.slug,
      commonAliases: p.commonAliases,
      groups: p.groups,
      kind: p.kind,
      region: p.region,
      ...(p.holderLabel ? { holderLabel: p.holderLabel } : {}),
    })),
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
          visaPolicy: d.visaPolicy,
          needsCheck: d.needsCheck,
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

/** Browser-side link helpers (same rules as src/data/load.ts). */
export const clientPairPath = (passportSlug: string, destId: string) => `/${passportSlug}-passport/${destId}/`;
export const clientHolderLabel = (p: { name: string; holderLabel?: string }) =>
  p.holderLabel ?? `${p.name} passport holders`;
