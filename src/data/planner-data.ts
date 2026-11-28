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
          countryCode: d.countryCode,
          returningResident: d.returningResident,
          arrivalCard: d.arrivalCard,
          entryPoints: d.entryPoints,
          defaultEntryPoint: d.defaultEntryPoint,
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

/** Country names by id ("schengen" → "Schengen area"), for describing documents. */
export const namesFrom = (passports: { id: string; name: string }[]) =>
  new Map<string, string>([...passports.map((p) => [p.id, p.name] as [string, string]), ['schengen', 'Schengen area']]);

/** Ids of Schengen countries (a visa from any of them counts as a "Schengen" document). */
export const schengenFrom = (passports: { id: string; groups: readonly string[] }[]) =>
  new Set(passports.filter((p) => p.groups.includes('schengen')).map((p) => p.id));
