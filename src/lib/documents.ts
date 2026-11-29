/**
 * "OTHER VISAS AND RESIDENCE": the traveller's other documents and what they change.
 *
 * A document is { issuer, type, validUntil }. issuer is a country id from passports.json
 * (e.g. "us") or "schengen"; type is visa | residence | permanent_residence. Documents are
 * stored only in the visitor's browser (src/scripts/documents-store.ts), never on a server.
 *
 * getResult() decides, for one passport at one destination:
 *   1. Returning resident: a residence card issued BY the destination itself, valid on arrival
 *      → the destination's returningResident rules instead of tourist rules.
 *   2. A special rule for holders of another country's visa or residence card (data:
 *      visaPolicy.concessions): a listed document, valid long enough → its effect, naming the
 *      document and the conditions.
 *   3. Otherwise the passport-only result.
 *   For every document that did NOT change anything there is a one-line reason (wrong issuer,
 *   wrong type, expires before arrival, not valid long enough, not needed).
 *   `potential` = special rules that would improve the result if the traveller had a document.
 * Pure functions: used at build time, in the browser and in tests (scripts/test-documents.ts).
 * UI wording rule: say "visa or residence card from another country"; never "concession".
 */
import { concessionsFor, resolveRule, type PolicyConcession, type PolicyDestination, type PolicyPassport, type PolicyReturningResident, type ResolvedRule } from './policy.ts';
import { addDays, daysBetween, formatDay, parseDay, toDay } from './dates.ts';
import type { Status } from '../data/schema.ts';
import { STATUS_INFO } from './status.ts';

export type DocType = 'visa' | 'residence' | 'permanent_residence';
export const DOC_TYPES: DocType[] = ['visa', 'residence', 'permanent_residence'];
/** Labels for the guided steps' tiles. */
export const DOC_TYPE_LABELS: Record<DocType, string> = {
  visa: 'Visa (sticker in passport or eVisa)',
  residence: 'Residence card or permit',
  permanent_residence: 'Permanent residence or green card',
};
/** Short nouns used in sentences: "US visa", "UK residence card". */
const DOC_NOUN: Record<DocType, string> = { visa: 'visa', residence: 'residence card', permanent_residence: 'permanent residence card' };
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

/** Short adjective-like names used before a document: "US visa", "UK residence card", "Schengen visa". */
const SHORT: Record<string, string> = { us: 'US', gb: 'UK', schengen: 'Schengen', ae: 'UAE', kr: 'South Korea', nz: 'New Zealand' };
/** Names that take "the" in a sentence. */
const WITH_THE: Record<string, string> = { us: 'the US', gb: 'the UK', schengen: 'Europe (Schengen area)', ae: 'the UAE', nl: 'the Netherlands', ph: 'the Philippines' };

/** Full name for tiles and lists: "United States", "Schengen area (Europe)". */
export const issuerName = (issuer: string, names: Names) => (issuer === 'schengen' ? 'Schengen area (Europe)' : (names.get(issuer) ?? issuer));
/** In a sentence: "the US", "Japan", "Europe (Schengen area)". */
export const issuerPhrase = (issuer: string, names: Names) => WITH_THE[issuer] ?? names.get(issuer) ?? issuer;
const issuerShort = (issuer: string, names: Names) => SHORT[issuer] ?? names.get(issuer) ?? issuer;

/** "US visa", "US green card", "UK residence card", "Schengen visa". */
export function describeDocument(doc: Pick<TravelDocument, 'issuer' | 'type'>, names: Names): string {
  if (doc.issuer === 'us' && doc.type === 'permanent_residence') return 'US green card';
  return `${issuerShort(doc.issuer, names)} ${DOC_NOUN[doc.type]}`;
}

/** "a, b or c" */
export const orList = (items: string[]) => (items.length > 1 ? `${items.slice(0, -1).join(', ')} or ${items[items.length - 1]}` : (items[0] ?? ''));

/** "visa or residence card" from the accepted types. */
function kindsText(types: Set<string>): string {
  const kinds: string[] = [];
  if (types.has('visa')) kinds.push('visa');
  if (types.has('residence')) kinds.push('residence card');
  else if (types.has('permanent_residence')) kinds.push('permanent residence card');
  return orList(kinds);
}

/** "visa or residence card from the US, Japan or Europe (Schengen area)". */
export function describeAccepted(c: PolicyConcession, names: Names): string {
  const issuers = [...new Set(c.acceptedDocuments.map((a) => a.issuer))].map((i) => issuerPhrase(i, names));
  return `${kindsText(new Set(c.acceptedDocuments.flatMap((a) => a.types)))} from ${orList(issuers)}`;
}

/** "visa-free entry for up to 30 days", "an online travel permit instead of a visa (up to 14 days)". */
export function effectPhrase(e: { status: Status; maxStayDays: number | null }): string {
  const upTo = e.maxStayDays ? ` for up to ${e.maxStayDays} days` : '';
  switch (e.status) {
    case 'visa_free':
      return `visa-free entry${upTo}`;
    case 'online_permit':
      return `an online travel permit instead of a visa${e.maxStayDays ? ` (up to ${e.maxStayDays} days)` : ''}`;
    case 'visa_on_arrival':
      return `a visa on arrival${upTo}`;
    case 'evisa':
      return `an eVisa instead of an embassy visa${upTo}`;
    default:
      return STATUS_INFO[e.status].label.toLowerCase();
  }
}

/** "Visa required", "Visa-free, 14 days". */
export const resultText = (r: { status: Status; maxStayDays: number | null }) =>
  `${STATUS_INFO[r.status].label}${r.maxStayDays && r.status !== 'visa_required' && r.status !== 'citizen' ? `, ${r.maxStayDays} days` : ''}`;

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

/** Does a give the traveller a better result than b? A better status, or the same status with a longer stay. */
export function improves(a: { status: Status; maxStayDays: number | null }, b: { status: Status; maxStayDays: number | null }): boolean {
  if (RANK[a.status] !== RANK[b.status]) return RANK[a.status] > RANK[b.status];
  return a.maxStayDays !== null && b.maxStayDays !== null && a.maxStayDays > b.maxStayDays;
}

/** Statuses where the "You may not need a visa" question is asked. */
export const ASK_STATUSES: Status[] = ['visa_required', 'evisa', 'visa_on_arrival', 'online_permit'];

function issuerMatches(accepted: string, doc: TravelDocument, schengen: Set<string>): boolean {
  if (doc.issuer === accepted) return true;
  // A visa or residence card from any Schengen country counts as a "Schengen" document.
  return accepted === 'schengen' && (doc.issuer === 'schengen' || schengen.has(doc.issuer));
}

export type NotAppliedCode = 'wrong_issuer' | 'wrong_type' | 'expired' | 'too_short' | 'not_needed';

export interface NotApplied {
  document: TravelDocument;
  /** "US visa" */
  label: string;
  code: NotAppliedCode;
  /** One line, e.g. "Your US visa expires before you arrive, so this rule won't apply." */
  reason: string;
}

export interface DocumentEvaluation {
  /** The result for the passport alone. */
  baseResult: ResolvedRule;
  /** The result with the documents; null when returning-resident rules apply instead (see `resident`). */
  finalResult: ResolvedRule | null;
  /** The document that changed the result, if any. */
  changedBy: {
    document: TravelDocument;
    label: string;
    validUntil: string;
    kind: 'special_rule' | 'resident';
    /** Conditions of the special rule (empty for residents). */
    conditions: readonly string[];
  } | null;
  /** Documents that did not change anything here, with the reason. */
  notApplied: NotApplied[];
  /** Special rules that would improve the result for someone holding a matching document. */
  potential: PolicyConcession[];

  // Kept for the existing callers (same information):
  base: ResolvedRule;
  resident: { document: string; validUntil: string; rule: PolicyReturningResident } | null;
  applied: { concession: PolicyConcession; document: string; validUntil: string } | null;
  /** = notApplied as {document label, reason}. */
  problems: { document: string; reason: string }[];
}

export interface ResultContext {
  /** Today, YYYY-MM-DD (used when the arrival date is unknown, and for temporary rules). */
  today: string;
  names: Names;
  /** Ids of Schengen countries (passports with the "schengen" group). */
  schengen: Set<string>;
}

/**
 * THE function: passport + destination + documents + arrival date →
 * baseResult, finalResult, changedBy, notApplied (and potential).
 * arrivalDate null = unknown (documents are then checked against today).
 */
export function getResult(
  passport: PolicyPassport,
  dest: PolicyDestination,
  documents: TravelDocument[],
  arrivalDate: string | null,
  ctx: ResultContext,
): DocumentEvaluation {
  const { names, schengen, today } = ctx;
  const base = resolveRule(dest, passport, today);
  const out: DocumentEvaluation = {
    baseResult: base,
    finalResult: base,
    changedBy: null,
    notApplied: [],
    potential: [],
    base,
    resident: null,
    applied: null,
    problems: [],
  };
  const docs = documents.filter((d) => d.issuer && d.type && parseDay(d.validUntil));
  const place = dest.name ?? 'this country';
  const label = (d: TravelDocument) => describeDocument(d, names);
  const reasons = new Map<string, NotApplied>(); // best (most specific) reason per document
  const SPECIFIC: Record<NotAppliedCode, number> = { wrong_issuer: 0, not_needed: 1, wrong_type: 2, too_short: 3, expired: 4 };
  const note = (d: TravelDocument, code: NotAppliedCode, reason: string) => {
    const prev = reasons.get(d.id);
    if (!prev || SPECIFIC[code] > SPECIFIC[prev.code]) reasons.set(d.id, { document: d, label: label(d), code, reason });
  };
  const finish = () => {
    const used = out.changedBy?.document.id;
    out.notApplied = docs
      .filter((d) => d.id !== used && !alsoQualifies.has(d.id))
      .map((d) => reasons.get(d.id) ?? { document: d, label: label(d), code: 'wrong_issuer' as const, reason: `Your ${label(d)} doesn't change entry rules for ${place}.` });
    out.problems = out.notApplied.map((n) => ({ document: n.label, reason: n.reason }));
    return out;
  };
  const alsoQualifies = new Set<string>();

  if (base.status === 'citizen' || passport.kind === 'special_document') {
    for (const d of docs) note(d, 'not_needed', base.status === 'citizen' ? `You don't need your ${label(d)} for ${place}: it's your own country.` : `Your ${label(d)} doesn't change the rules for this travel document.`);
    return finish();
  }

  const arrivalIso = arrivalDate ?? today;
  const arrival = parseDay(arrivalIso)!;
  /** "before you arrive" / "already" wording. */
  const expiredText = (d: TravelDocument, what: string) =>
    arrivalDate
      ? `Your ${label(d)} expires before you arrive (${formatDay(parseDay(d.validUntil)!)}), so ${what} won't apply.`
      : `Your ${label(d)} has expired (${formatDay(parseDay(d.validUntil)!)}), so ${what} won't apply.`;

  // 1. Returning resident (a residence card issued by this destination).
  const rr = dest.returningResident;
  for (const d of docs.filter((x) => x.issuer === dest.countryCode && rr.types.includes(x.type))) {
    if (daysBetween(arrival, parseDay(d.validUntil)!) < 0) note(d, 'expired', expiredText(d, 'returning-resident rules'));
    else if (!out.resident) {
      out.resident = { document: label(d), validUntil: d.validUntil, rule: rr };
      out.changedBy = { document: d, label: label(d), validUntil: d.validUntil, kind: 'resident', conditions: [] };
      out.finalResult = null;
    } else alsoQualifies.add(d.id);
  }
  if (out.resident) return finish();

  // 2. Special rules for other visas / residence.
  let best: { c: PolicyConcession; d: TravelDocument } | null = null;
  for (const c of concessionsFor(dest, passport, today)) {
    const better = improves(c.effect, base);
    let matched = false;
    for (const d of docs) {
      for (const a of c.acceptedDocuments) {
        if (!issuerMatches(a.issuer, d, schengen)) continue;
        if (!better) {
          note(d, 'not_needed', `You don't need your ${label(d)} for ${place}: your passport already gets ${resultText(base).toLowerCase()}.`);
          continue;
        }
        if (!a.types.includes(d.type)) {
          note(d, 'wrong_type', `Your ${label(d)} isn't accepted for ${place}: the rule needs a ${kindsText(new Set(a.types))} from ${issuerPhrase(a.issuer, names)}.`);
          continue;
        }
        const until = parseDay(d.validUntil)!;
        const spare = daysBetween(arrival, until);
        const min = a.minValidityDays ?? 0;
        if (spare < 0) note(d, 'expired', expiredText(d, 'this rule'));
        else if (spare < min) {
          note(d, 'too_short', `Your ${label(d)} must still be valid ${min} days after ${arrivalDate ? 'you arrive' : 'today'} (until ${formatDay(addDays(arrival, min))}), but it expires on ${formatDay(until)}.`);
        } else {
          matched = true;
          if (!best) best = { c, d };
          else if (improves(c.effect, best.c.effect)) {
            alsoQualifies.add(best.d.id);
            best = { c, d };
          } else if (best.d.id !== d.id) alsoQualifies.add(d.id);
        }
      }
    }
    if (better && !matched) out.potential.push(c);
  }
  if (best) {
    const { c, d } = best;
    out.applied = { concession: c, document: label(d), validUntil: d.validUntil };
    out.changedBy = { document: d, label: label(d), validUntil: d.validUntil, kind: 'special_rule', conditions: c.conditions };
    out.finalResult = ruleFromConcession(base, c, label(d));
    out.potential = out.potential.filter((p) => improves(p.effect, c.effect));
  }
  return finish();
}

/** Back-compatible wrapper (object argument). */
export function evaluateDocuments(input: {
  dest: PolicyDestination;
  passport: PolicyPassport;
  documents: TravelDocument[];
  arrival: string | null;
  today: string;
  names: Names;
  schengen: Set<string>;
}): DocumentEvaluation {
  return getResult(input.passport, input.dest, input.documents, input.arrival, input);
}

/** The passport rule with a special rule's effect applied. */
function ruleFromConcession(base: ResolvedRule, c: PolicyConcession, docLabel: string): ResolvedRule {
  return {
    ...base,
    status: c.effect.status,
    maxStayDays: c.effect.maxStayDays,
    actionText: c.effect.actionText,
    notes: c.notesSourceUrl ? c.notes : '',
    sourceUrl: c.sourceUrl,
    applyUrl: c.applyUrl ?? null,
    verified: c.verified,
    lastVerified: c.lastVerified,
    expiresOn: c.expiresOn ?? null,
    matched: { kind: 'special', id: c.id, label: `With your ${docLabel}` },
    needsCheck: false,
  };
}

/** The rule to show/use after documents. Null when returning-resident rules apply. */
export const effectiveRule = (ev: DocumentEvaluation): ResolvedRule | null => ev.finalResult;

/**
 * Which issuers and document types can change anything for this passport, across all
 * destinations (special rules that improve the result, plus each destination's own residence
 * cards for returning residents).
 */
export function relevantIssuers(passport: PolicyPassport, destinations: PolicyDestination[], today: string): Map<string, Set<DocType>> {
  const out = new Map<string, Set<DocType>>();
  const add = (issuer: string, types: readonly string[]) => {
    const set = out.get(issuer) ?? new Set<DocType>();
    types.forEach((t) => set.add(t as DocType));
    out.set(issuer, set);
  };
  if (passport.kind === 'special_document') return out;
  for (const dest of destinations) {
    const base = resolveRule(dest, passport, today);
    if (base.status === 'citizen') continue;
    add(dest.countryCode, dest.returningResident.types);
    for (const c of concessionsFor(dest, passport, today)) {
      if (!improves(c.effect, base)) continue;
      for (const a of c.acceptedDocuments) add(a.issuer, a.types);
    }
  }
  return out;
}

/** Issuers from special rules only (not returning residents), most useful first. For the benefit line and tiles. */
export function specialRuleIssuers(passport: PolicyPassport, destinations: PolicyDestination[], today: string): { issuers: string[]; destinations: string[] } {
  const count = new Map<string, number>();
  const dests: string[] = [];
  if (passport.kind === 'special_document') return { issuers: [], destinations: [] };
  for (const dest of destinations) {
    const base = resolveRule(dest, passport, today);
    if (base.status === 'citizen') continue;
    const useful = concessionsFor(dest, passport, today).filter((c) => improves(c.effect, base));
    if (!useful.length) continue;
    dests.push(dest.id);
    for (const i of new Set(useful.flatMap((c) => c.acceptedDocuments.map((a) => a.issuer)))) count.set(i, (count.get(i) ?? 0) + 1);
  }
  const PREFERRED = ['us', 'gb', 'schengen', 'jp', 'ca', 'au', 'nz', 'sg', 'kr'];
  const pref = (i: string) => (PREFERRED.indexOf(i) < 0 ? 99 : PREFERRED.indexOf(i));
  const issuers = [...count.keys()].sort((a, b) => count.get(b)! - count.get(a)! || pref(a) - pref(b) || a.localeCompare(b));
  return { issuers, destinations: dests };
}

/**
 * The "You may not need a visa" callout text for a result, or null when it shouldn't be asked
 * (result already good, nothing could change it, or a document already changed it).
 */
export function calloutText(ev: DocumentEvaluation, holders: string, names: Names): string | null {
  if (ev.changedBy || !ev.potential.length || !ASK_STATUSES.includes(ev.baseResult.status)) return null;
  // The best special rule on offer.
  const c = ev.potential.reduce((a, b) => (improves(b.effect, a.effect) ? b : a));
  return `${holders} can get ${effectPhrase(c.effect)} if they have a valid ${describeAccepted(c, names)}.`;
}

/** Today as YYYY-MM-DD in the visitor's time zone. */
export const todayIsoLocal = () => {
  const n = new Date();
  return toDay(new Date(Date.UTC(n.getFullYear(), n.getMonth(), n.getDate())));
};

/**
 * What one document changes across destinations (for the guided steps' result screen):
 * compares the results with the other documents only vs. with this one added.
 */
export function documentChanges(
  passport: PolicyPassport,
  destinations: (PolicyDestination & { name: string })[],
  others: TravelDocument[],
  doc: TravelDocument,
  ctx: ResultContext,
): { destination: string; before: string; after: string }[] {
  const text = (ev: DocumentEvaluation) => (ev.finalResult ? resultText(ev.finalResult) : 'Returning resident');
  const out: { destination: string; before: string; after: string }[] = [];
  for (const dest of destinations) {
    const before = getResult(passport, dest, others, null, ctx);
    const after = getResult(passport, dest, [...others, doc], null, ctx);
    if (after.changedBy?.document.id === doc.id && text(before) !== text(after)) {
      out.push({ destination: dest.name, before: text(before), after: text(after) });
    }
  }
  return out;
}
