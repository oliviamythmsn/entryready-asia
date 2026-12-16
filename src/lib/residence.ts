/**
 * "WHERE DO YOU LIVE?" — for destinations whose visa route depends on the traveller's country
 * of residence (Japan's eVISA: visaPolicy.residenceRoutes).
 *
 * Used only when the passport's own result is "visa_required". The default residence is the
 * passport country. Pure functions: run at build time AND in the browser.
 */
import type { ResidenceRoutes, Status } from '../data/schema.ts';

export interface ChosenRoute {
  id: string;
  status: Status;
  verdict: string;
  actionText: string;
  /** Route conditions, then the shared eVisa conditions when the route uses the eVisa. */
  conditions: string[];
  usesEvisa: boolean;
  warning: string | null;
  sourceUrl: string;
  verified: boolean;
  lastVerified: string | null;
}

/** Saved residence choice (this browser only). */
export const RESIDENCE_KEY = 'entryready:residence';

/** Does the residence question apply to this result? */
export const asksResidence = (routes: ResidenceRoutes | undefined, status: Status | null | undefined): routes is ResidenceRoutes =>
  Boolean(routes) && status === 'visa_required';

/** The route for a passport holder living in `residence` (a passport id). */
export function pickRoute(routes: ResidenceRoutes, passportId: string, residence: string): ChosenRoute {
  const hit = routes.routes.find((r) => r.residence.includes(residence) && (!r.nationals || r.nationals.includes(passportId)));
  const r = hit ?? routes.fallback;
  return {
    id: hit?.id ?? 'fallback',
    status: r.status,
    verdict: r.verdict,
    actionText: r.actionText,
    conditions: [...(r.conditions ?? []), ...(r.usesEvisa ? routes.evisaConditions : [])],
    usesEvisa: r.usesEvisa,
    warning: r.usesEvisa ? routes.warning : null,
    sourceUrl: routes.sourceUrl,
    verified: routes.verified,
    lastVerified: routes.lastVerified,
  };
}
