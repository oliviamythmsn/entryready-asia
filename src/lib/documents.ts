/**
 * "OTHER VISAS OR RESIDENCE": the traveller's extra documents and what they change.
 *
 * A document is { issuer, type, validUntil }. issuer is a country id from
 * passports.json (e.g. "us") or "schengen". Documents are stored only in the
 * visitor's browser (src/scripts/documents-store.ts), never on a server.
 *
 * evaluateDocuments() decides, for one destination and passport:
 *   1. Returning resident: a residence permit issued BY the destination itself, valid
 *      on arrival → show the destination's returningResident rule instead of tourist rules.
 *   2. Concession: a document listed in a concession's acceptedDocuments, valid long
 *      enough after arrival → show the concession's rule and which document made the difference.
 *   3. Otherwise the passport rule, plus:
 *      - problems: why an entered document does NOT count (expires before arrival,
 *        not valid long enough, wrong document type)
 *      - potential: concessions that would give a better result if the traveller held
 *        a matching document (for "Visa required, unless you hold …")
 * Pure functions: used at build time, in the browser and in tests.
 */
import { concessionsFor, resolveRule, type PolicyConcession, type PolicyDestination, type PolicyPassport, type PolicyReturningResident, type ResolvedRule } from './policy.ts';
import { addDays, daysBetween, formatDay, parseDay, toDay } from './dates.ts';
import type { Status } from '../data/schema.ts';

export type DocType = 'visa' | 'temporary_residence' | 'permanent_residence' | 'apec_card';
export const DOC_TYPES: DocType[] = ['visa', 'temporary_residence', 'permanent_residence', 'apec_card'];
export const DOC_TYPE_LABELS: Record<DocType, string> = {
  visa: 'Visa',
  temporary_residence: 'Temporary residence permit',
  permanent_residence: 'Permanent residence',
  apec_card: 'APEC Business Travel Card',
};
export const MAX_DOCUMENTS = 3;

export interface TravelDocument {
  id: string;
  /** Country id from passports.json, or "schengen". */
  issuer: string;
  type: DocType;
  /** YYYY-MM-DD */
  validUntil: string;
}

/** Country names by id, plus "schengen". */
export type Names = Map<string, string>;
export const issuerName = (issuer: string, names: Names) => (issuer === 'schengen' ? 'Schengen area' : (names.get(issuer) ?? issuer));

/** "United States visa", "Japan permanent residence", "Schengen area visa". */
export function describeDocument(doc: Pick<TravelDocument, 'issuer' | 'type'>, names: Names): string {
  if (doc.type === 'apec_card') return 'APEC Business Travel Card';
  return `${issuerName(doc.issuer, names)} ${DOC_TYPE_LABELS[doc.type].toLowerCase()}`;
}

/** "United States, Japan or Schengen area visa or residence permit" (for hints). */
export function describeAccepted(concession: PolicyConcession, names: Names): string {
  const issuers = [...new Set(concession.acceptedDocuments.map((a) => a.issuer))].filter((i) => i !== 'any');
  const types = new Set(concession.acceptedDocuments.flatMap((a) => a.types));
  const kinds: string[] = [];
  if (types.has('visa')) kinds.push('visa');
  if (types.has('temporary_residence') && types.has('permanent_residence')) kinds.push('residence permit');
  else if (types.has('permanent_residence')) kinds.push('permanent residence');
  else if (types.has('temporary_residence')) kinds.push('temporary residence permit');
  if (types.has('apec_card')) kinds.push('APEC Business Travel Card');
  const who = issuers.map((i) => issuerName(i, names));
  const list = who.length > 1 ? `${who.slice(0, -1).join(', ')} or ${who[who.length - 1]}` : (who[0] ?? '');
  return `${list} ${kinds.join(' or ')}`.trim();
}

/** Better results rank higher. */
const RANK: Record<Status, number> = {
  citizen: 6,
  visa_free: 5,
  visa_on_arrival: 4,
  online_permit: 3,
  evisa: 2,
  visa_required: 1,
  check_with_embassy: 0,
};
export const isBetter = (a: Status, b: Status) => RANK[a] > RANK[b];

/** Does rule a give the traveller a better result than b? A better status, or the same status with a longer stay. */
export function improves(a: { status: Status; maxStayDays: number | null }, b: { status: Status; maxStayDays: number | null }): boolean {
  if (RANK[a.status] !== RANK[b.status]) return RANK[a.status] > RANK[b.status];
  return a.maxStayDays !== null && b.maxStayDays !== null && a.maxStayDays > b.maxStayDays;
}

function issuerMatches(accepted: string, doc: TravelDocument, schengen: Set<string>): boolean {
  if (accepted === 'any') return true;
  if (doc.issuer === accepted) return true;
  // A visa or permit from any Schengen country counts as a "Schengen" document.
  return accepted === 'schengen' && schengen.has(doc.issuer);
}

export interface DocumentProblem {
  document: string;
  reason: string;
}

export interface DocumentEvaluation {
  /** The rule for the passport alone. */
  base: ResolvedRule;
  /** Set when a residence permit from this destination applies. */
  resident: { document: string; validUntil: string; rule: PolicyReturningResident } | null;
  /** Set when a concession applies thanks to one of the documents. */
  applied: { concession: PolicyConcession; document: string; validUntil: string } | null;
  /** Entered documents that do not count, with the reason. */
  problems: DocumentProblem[];
  /** Concessions that would improve the result, for which no document was entered. */
  potential: PolicyConcession[];
}

export interface EvaluateInput {
  dest: PolicyDestination;
  passport: PolicyPassport;
  documents: TravelDocument[];
  /** Arrival date YYYY-MM-DD, or null when unknown (then today is used). */
  arrival: string | null;
  today: string;
  names: Names;
  /** Ids of Schengen countries (passports with the "schengen" group). */
  schengen: Set<string>;
}

export function evaluateDocuments(input: EvaluateInput): DocumentEvaluation {
  const { dest, passport, names, schengen } = input;
  const base = resolveRule(dest, passport, input.today);
  const result: DocumentEvaluation = { base, resident: null, applied: null, problems: [], potential: [] };
  if (base.status === 'citizen' || passport.kind === 'special_document') return result;

  const arrivalIso = input.arrival ?? input.today;
  const arrival = parseDay(arrivalIso)!;
  const when = input.arrival ? `you arrive on ${formatDay(arrival)}` : 'today';
  const docs = input.documents.filter((d) => d.issuer && d.type && parseDay(d.validUntil));

  // 1. Returning resident (a residence permit issued by this destination).
  const rr = dest.returningResident;
  for (const doc of docs.filter((d) => d.issuer === dest.countryCode && rr.types.includes(d.type))) {
    const until = parseDay(doc.validUntil)!;
    if (daysBetween(arrival, until) < 0) {
      result.problems.push({
        document: describeDocument(doc, names),
        reason: `It expires on ${formatDay(until)}, before ${when}, so returning-resident rules don't apply.`,
      });
    } else if (!result.resident) {
      result.resident = { document: describeDocument(doc, names), validUntil: doc.validUntil, rule: rr };
    }
  }
  if (result.resident) return result;

  // 2. Concessions.
  for (const c of concessionsFor(dest, passport, input.today)) {
    if (!improves(c, base)) continue;
    let matched = false;
    for (const doc of docs) {
      for (const a of c.acceptedDocuments) {
        if (!issuerMatches(a.issuer, doc, schengen)) continue;
        const label = describeDocument(doc, names);
        if (!a.types.includes(doc.type)) {
          result.problems.push({
            document: label,
            reason: `This rule accepts a ${describeAccepted(c, names)}, not a ${DOC_TYPE_LABELS[doc.type].toLowerCase()}.`,
          });
          continue;
        }
        const until = parseDay(doc.validUntil)!;
        const spare = daysBetween(arrival, until);
        if (spare < 0) {
          result.problems.push({ document: label, reason: `It expires on ${formatDay(until)}, before ${when}, so it can't be used.` });
        } else if (spare < a.minValidityDays) {
          const needed = formatDay(addDays(arrival, a.minValidityDays));
          result.problems.push({
            document: label,
            reason: `It must still be valid ${a.minValidityDays} days after ${input.arrival ? 'arrival' : 'today'} (until ${needed}), but it expires on ${formatDay(until)}.`,
          });
        } else if (!result.applied || improves(c, result.applied.concession)) {
          result.applied = { concession: c, document: label, validUntil: doc.validUntil };
          matched = true;
        } else {
          matched = true;
        }
      }
    }
    if (!matched) result.potential.push(c);
  }
  if (result.applied) result.potential = result.potential.filter((c) => improves(c, result.applied!.concession));
  // Problems only matter when no document worked.
  if (result.applied) result.problems = [];
  return result;
}

/**
 * Which issuers and document types can change anything for this passport, across all
 * destinations. Empty = hide the "Other visas or residence" section.
 */
export function relevantIssuers(
  passport: PolicyPassport,
  destinations: PolicyDestination[],
  today: string,
  allCountryIds: string[],
): Map<string, Set<DocType>> {
  const out = new Map<string, Set<DocType>>();
  const add = (issuer: string, types: readonly string[]) => {
    const ids = issuer === 'any' ? allCountryIds : [issuer];
    for (const id of ids) {
      const set = out.get(id) ?? new Set<DocType>();
      types.forEach((t) => set.add(t as DocType));
      out.set(id, set);
    }
  };
  if (passport.kind === 'special_document') return out;
  for (const dest of destinations) {
    const base = resolveRule(dest, passport, today);
    if (base.status === 'citizen') continue;
    add(dest.countryCode, dest.returningResident.types);
    for (const c of concessionsFor(dest, passport, today)) {
      if (!improves(c, base)) continue;
      for (const a of c.acceptedDocuments) add(a.issuer, a.types);
    }
  }
  return out;
}

/** Today as YYYY-MM-DD in the visitor's time zone. */
export const todayIsoLocal = () => {
  const n = new Date();
  return toDay(new Date(Date.UTC(n.getFullYear(), n.getMonth(), n.getDate())));
};

/** The rule to show/use after documents: the concession's rule if one applied, else the passport rule. Null when returning resident. */
export function effectiveRule(ev: DocumentEvaluation): ResolvedRule | null {
  if (ev.resident) return null;
  if (!ev.applied) return ev.base;
  const c = ev.applied.concession;
  return {
    ...ev.base,
    status: c.status,
    maxStayDays: c.maxStayDays,
    actionText: c.actionText,
    notes: c.notes,
    sourceUrl: c.sourceUrl,
    applyUrl: c.applyUrl ?? null,
    verified: c.verified,
    lastVerified: c.lastVerified,
    expiresOn: c.expiresOn ?? null,
    matched: { kind: 'special', id: c.id, label: `With your ${ev.applied.document}` },
    needsCheck: false,
  };
}

/**
 * The "unless you hold" sentence, e.g.
 * "Visa required — unless you hold a valid United States or Schengen area visa (then: Visa-free, up to 30 days)."
 * Empty string when there is nothing to suggest. Used on the server and in the browser.
 */
export function hintText(ev: DocumentEvaluation, names: Names, statusLabel: (s: Status) => string): string {
  if (ev.resident || !ev.potential.length) return '';
  const stay = (r: { status: Status; maxStayDays: number | null }) =>
    `${statusLabel(r.status)}${r.maxStayDays ? `, up to ${r.maxStayDays} days` : ''}`;
  const current = effectiveRule(ev) ?? ev.base;
  const options = ev.potential.map((c) => `a valid ${describeAccepted(c, names)} (then: ${stay(c)})`);
  return `${stay(current)} — unless you hold ${options.join(', or ')}.`;
}
