/**
 * VISA POLICY LOOKUP: what does a holder of passport X need for destination Y?
 *
 * Order (the same everywhere: pages, browser, check-data, tests):
 *   1. Special documents (refugee travel documents etc.) → "check with the embassy"
 *   2. special  – one-off arrangements (own citizens, HK/Macao/Taiwan permits, trial schemes)
 *   3. groups   – the published lists; a passport may be in at most ONE group
 *   4. default  – everyone else
 * Rules whose "expiresOn" date has passed are skipped (and reported as ended).
 *
 * Pure functions with no page code, so they run at build time AND in the browser.
 */
import type { Status } from '../data/schema.ts';

/** The fields of a passport the lookup needs. */
export interface PolicyPassport {
  id: string;
  groups: readonly string[];
  kind: 'national' | 'special_document';
}

interface RuleLike {
  status: Status;
  maxStayDays: number | null;
  actionText: string;
  notes: string;
  /** Notes are shown only when they have their own official source. */
  notesSourceUrl?: string;
  /** Conditions from the rule's own source, shown with the result. */
  conditions?: readonly string[];
  sourceUrl: string;
  applyUrl?: string | null;
  verified: boolean;
  lastVerified: string | null;
  expiresOn?: string | null;
}
interface ListedRule extends RuleLike {
  id: string;
  label: string;
  passports: readonly string[];
}
/** A special rule for holders of another country's visa or residence card (data: visaPolicy.concessions). */
export interface PolicyConcession {
  id: string;
  appliesTo: readonly string[];
  /** Passports that might qualify but are not confirmed: never applied. */
  needsCheck: readonly string[];
  acceptedDocuments: readonly { issuer: string; types: readonly string[]; minValidityDays?: number; notes?: string }[];
  effect: { status: Status; maxStayDays: number | null; actionText: string };
  conditions: readonly string[];
  notes: string;
  notesSourceUrl?: string;
  sourceUrl: string;
  applyUrl?: string | null;
  verified: boolean;
  lastVerified: string | null;
  expiresOn?: string | null;
}

export interface PolicyReturningResident {
  types: readonly string[];
  actionText: string;
  reEntryPermit: string;
  arrivalCard: string;
  notes: string;
  sourceUrl: string;
  verified: boolean;
  lastVerified: string | null;
}

/** The fields of a destination the lookup needs. */
export interface PolicyDestination {
  id: string;
  /** Country name, for messages ("doesn't change entry rules for Japan"). */
  name?: string;
  /** This destination's own id in passports.json (its residence permits make you a returning resident). */
  countryCode: string;
  returningResident: PolicyReturningResident;
  visaPolicy: {
    groups: readonly ListedRule[];
    default: RuleLike;
    special: readonly ListedRule[];
    concessions?: readonly PolicyConcession[];
    /** "Where do you live?" routes (src/lib/residence.ts); not used by the lookup itself. */
    residenceRoutes?: import('../data/schema.ts').ResidenceRoutes;
  };
  needsCheck: readonly string[];
}

export interface ResolvedRule {
  status: Status;
  maxStayDays: number | null;
  actionText: string;
  notes: string;
  /** Conditions from the rule's source (e.g. "ePassport required"); [] = none. */
  conditions: string[];
  sourceUrl: string;
  /** Official page where you apply (eVisa, online permit, e-VoA), or null when not added yet. */
  applyUrl: string | null;
  verified: boolean;
  lastVerified: string | null;
  /** Last day a temporary rule applies, or null. */
  expiresOn: string | null;
  /** Where the answer came from. */
  matched: { kind: 'document' | 'special' | 'group' | 'default'; id: string; label: string };
  /** true = this passport is on the destination's "needsCheck" list: we are not sure yet. */
  needsCheck: boolean;
  /** Temporary rules for this passport that have already ended (skipped). */
  ended: { id: string; label: string; expiresOn: string }[];
}

/** Does a list (passport ids and/or group tags) include this passport? */
export function listIncludes(list: readonly string[], passport: PolicyPassport): boolean {
  return list.some((entry) => entry === passport.id || passport.groups.includes(entry));
}

/** Is a temporary rule over? (today and expiresOn are YYYY-MM-DD strings) */
export function hasEnded(rule: { expiresOn?: string | null }, today: string): boolean {
  return Boolean(rule.expiresOn && rule.expiresOn < today);
}

/** Text used when the passport is a special travel document. */
export const DOCUMENT_RULE = {
  status: 'check_with_embassy' as Status,
  actionText:
    "Rules for this travel document are decided case by case. Contact the destination's embassy or consulate before you book.",
  notes:
    'Refugee travel documents, stateless persons\' documents and UN laissez-passer are treated differently from national passports, and airlines check them carefully.',
};

/** Resolve the rule for one passport at one destination. */
export function resolveRule(dest: PolicyDestination, passport: PolicyPassport, today: string): ResolvedRule {
  const policy = dest.visaPolicy;
  const needsCheck = dest.needsCheck.includes(passport.id);

  if (passport.kind === 'special_document') {
    return {
      ...DOCUMENT_RULE,
      conditions: [],
      maxStayDays: null,
      sourceUrl: policy.default.sourceUrl,
      applyUrl: null,
      verified: false,
      lastVerified: null,
      expiresOn: null,
      matched: { kind: 'document', id: 'special-document', label: 'Other travel documents' },
      needsCheck: false,
      ended: [],
    };
  }

  const ended: ResolvedRule['ended'] = [];
  const pick = (rules: readonly ListedRule[], kind: 'special' | 'group'): ResolvedRule | null => {
    for (const rule of rules) {
      if (!listIncludes(rule.passports, passport)) continue;
      if (hasEnded(rule, today)) {
        ended.push({ id: rule.id, label: rule.label, expiresOn: rule.expiresOn! });
        continue;
      }
      return toResolved(rule, { kind, id: rule.id, label: rule.label }, needsCheck, ended);
    }
    return null;
  };

  return (
    pick(policy.special, 'special') ??
    pick(policy.groups, 'group') ??
    toResolved(policy.default, { kind: 'default', id: 'default', label: 'Everyone else' }, needsCheck, ended)
  );
}

function toResolved(
  rule: RuleLike,
  matched: ResolvedRule['matched'],
  needsCheck: boolean,
  ended: ResolvedRule['ended'],
): ResolvedRule {
  return {
    status: rule.status,
    maxStayDays: rule.maxStayDays,
    actionText: rule.actionText,
    // Notes without their own source are never shown (check-data lists them).
    notes: rule.notesSourceUrl ? rule.notes : '',
    conditions: [...(rule.conditions ?? [])],
    sourceUrl: rule.sourceUrl,
    applyUrl: rule.applyUrl ?? null,
    verified: rule.verified,
    lastVerified: rule.lastVerified,
    expiresOn: rule.expiresOn ?? null,
    matched,
    needsCheck,
    ended,
  };
}

/** Concessions ("Other visas or residence") that can apply to this passport at this destination. */
export function concessionsFor(dest: PolicyDestination, passport: PolicyPassport, today: string): PolicyConcession[] {
  if (passport.kind === 'special_document') return [];
  return (dest.visaPolicy.concessions ?? []).filter(
    (c) => listIncludes(c.appliesTo, passport) && !c.needsCheck.includes(passport.id) && !hasEnded(c, today),
  );
}

/** Which group (if any) each listed passport belongs to. Used to check for duplicates. */
export function groupMembership(
  dest: PolicyDestination,
  passports: readonly PolicyPassport[],
): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (const p of passports) {
    const hits = dest.visaPolicy.groups.filter((g) => listIncludes(g.passports, p)).map((g) => g.id);
    if (hits.length) map.set(p.id, hits);
  }
  return map;
}
