/**
 * Loads and CHECKS all data in /data.
 *
 * Used by every page at build time and by "npm run check-data".
 * If anything is wrong, it throws one error listing every problem found,
 * which stops the build. Nothing half-broken is ever published.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { z } from 'zod';
import {
  DestinationSchema,
  PassportsFileSchema,
  ChangesFileSchema,
  ReportsFileSchema,
  type BorderReport,
  type Destination,
  type Passport,
  type RuleChange,
  GROUP_TAGS,
} from './schema.ts';
import { groupMembership, resolveRule, concessionsFor, type ResolvedRule } from '../lib/policy.ts';

/** The /data folder. Commands are always run from the project folder. */
const DATA_DIR = join(process.cwd(), 'data');

export interface SiteData {
  passports: Passport[];
  destinations: Destination[];
  /** Every rule change, newest first. */
  ruleChanges: RuleChange[];
  /** APPROVED traveller reports only, newest first. */
  borderReports: BorderReport[];
}

/** Turns Zod's error list into readable lines like "japan.json → rules.hk.status: ..." */
function describeIssues(file: string, error: z.ZodError): string[] {
  return error.issues.map((issue) => {
    const where = issue.path.length ? issue.path.join('.') : '(whole file)';
    return `${file} → ${where}: ${issue.message}`;
  });
}

function readJson(file: string, problems: string[]): unknown {
  try {
    return JSON.parse(readFileSync(join(DATA_DIR, file), 'utf8'));
  } catch (err) {
    problems.push(`${file}: could not read the file or it is not valid JSON (${(err as Error).message})`);
    return undefined;
  }
}

/** Today's date as YYYY-MM-DD (the build date). Temporary rules that ended before this are skipped. */
export function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Cache: 2,000+ pages call loadData(), so the files are read and checked once.
 * The cache is refreshed when any data file changes (useful while "npm run dev" runs).
 */
let cache: { stamp: string; data: SiteData } | null = null;

function dataStamp(): string {
  const files = ['passports.json', 'changes.json', 'reports.json', ...readdirSync(join(DATA_DIR, 'destinations')).map((f) => `destinations/${f}`)];
  return files
    .map((f) => {
      try {
        return `${f}:${statSync(join(DATA_DIR, f)).mtimeMs}`;
      } catch {
        return `${f}:missing`;
      }
    })
    .join('|');
}

/** Load everything, check everything. Throws if anything is wrong. */
export function loadData(): SiteData {
  const stamp = dataStamp();
  if (cache && cache.stamp === stamp) return cache.data;
  const data = loadDataUncached();
  cache = { stamp, data };
  return data;
}

function loadDataUncached(): SiteData {
  const problems: string[] = [];
  const today = new Date().toISOString().slice(0, 10);

  // 1. passports.json
  const passportsRaw = readJson('passports.json', problems);
  const passportsResult = PassportsFileSchema.safeParse(passportsRaw);
  const passports: Passport[] = passportsResult.success ? passportsResult.data.passports : [];
  if (!passportsResult.success && passportsRaw !== undefined) {
    problems.push(...describeIssues('passports.json', passportsResult.error));
  }
  const passportIds = new Set<string>();
  const passportSlugs = new Set<string>();
  for (const p of passports) {
    if (passportIds.has(p.id)) problems.push(`passports.json: passport id "${p.id}" is listed twice`);
    if (passportSlugs.has(p.slug)) problems.push(`passports.json: slug "${p.slug}" is listed twice`);
    if ((GROUP_TAGS as readonly string[]).includes(p.id)) {
      problems.push(`passports.json: passport id "${p.id}" clashes with a group tag of the same name`);
    }
    passportIds.add(p.id);
    passportSlugs.add(p.slug);
  }

  // 2. destinations/*.json (one file per country)
  const destinations: Destination[] = [];
  const files = readdirSync(join(DATA_DIR, 'destinations'))
    .filter((f) => f.endsWith('.json'))
    .sort();

  for (const fileName of files) {
    const file = `destinations/${fileName}`;
    const raw = readJson(file, problems);
    if (raw === undefined) continue;
    const result = DestinationSchema.safeParse(raw);
    if (!result.success) {
      problems.push(...describeIssues(file, result.error));
      continue;
    }
    const dest = result.data;

    // The id must match the file name (japan.json -> "japan").
    const expectedId = fileName.replace(/\.json$/, '');
    if (dest.id !== expectedId) {
      problems.push(`${file} → id: is "${dest.id}" but the file name says "${expectedId}"`);
    }

    checkPolicy(file, dest, passports, passportIds, today, problems);
    if (dest.lastVerified && dest.lastVerified > today) {
      problems.push(`${file} → lastVerified: ${dest.lastVerified} is in the future`);
    }
    destinations.push(dest);
  }

  if (destinations.length === 0 && problems.length === 0) {
    problems.push('data/destinations/ has no country files');
  }

  // 3. changes.json and reports.json
  const known = new Set(destinations.map((d) => d.id));
  const newestFirst = <T extends { date: string }>(x: T, y: T) => y.date.localeCompare(x.date);
  const checkItems = (file: string, items: { id: string; date: string; country: string }[]) => {
    const ids = new Set<string>();
    for (const item of items) {
      if (ids.has(item.id)) problems.push(`${file}: id "${item.id}" is used twice`);
      ids.add(item.id);
      if (!known.has(item.country)) problems.push(`${file} → ${item.id}: "${item.country}" is not a destination file in data/destinations/`);
      if (item.date > today) problems.push(`${file} → ${item.id}: date ${item.date} is in the future`);
    }
  };
  let ruleChanges: RuleChange[] = [];
  const changesRaw = readJson('changes.json', problems);
  if (changesRaw !== undefined) {
    const result = ChangesFileSchema.safeParse(changesRaw);
    if (!result.success) problems.push(...describeIssues('changes.json', result.error));
    else {
      checkItems('changes.json', result.data.changes);
      ruleChanges = [...result.data.changes].sort(newestFirst);
    }
  }
  let borderReports: BorderReport[] = [];
  const reportsRaw = readJson('reports.json', problems);
  if (reportsRaw !== undefined) {
    const result = ReportsFileSchema.safeParse(reportsRaw);
    if (!result.success) problems.push(...describeIssues('reports.json', result.error));
    else {
      checkItems('reports.json', result.data.reports);
      // Only approved reports ever reach the site.
      borderReports = result.data.reports.filter((r) => r.approved).sort(newestFirst);
    }
  }

  if (problems.length > 0) throw dataError(problems);

  const slugs = new Set(passports.map((p) => `${p.slug}-passport`));
  for (const d of destinations) {
    if (slugs.has(d.id)) problems.push(`destination id "${d.id}" clashes with a passport page address`);
  }
  if (problems.length > 0) throw dataError(problems);

  destinations.sort((a, b) => a.name.localeCompare(b.name));
  passports.sort((a, b) => a.name.localeCompare(b.name));
  return { passports, destinations, ruleChanges, borderReports };
}

function dataError(problems: string[]): Error {
  return new Error(
    `\n\nDATA CHECK FAILED: ${problems.length} problem(s) in /data:\n\n  • ` +
      problems.join('\n  • ') +
      '\n\nFix these in the JSON files and run the command again.\n',
  );
}

/**
 * Checks one destination's visaPolicy:
 * - every id/tag in every list exists
 * - no passport is in more than one group (the build fails on duplicates)
 * - group/special ids are unique; needsCheck passports are not also listed
 * - concession documents name a known country or "schengen"; concession needsCheck ids exist
 * - dates are not in the future (lastVerified)
 */
function checkPolicy(
  file: string,
  dest: Destination,
  passports: Passport[],
  passportIds: Set<string>,
  today: string,
  problems: string[],
) {
  const policy = dest.visaPolicy;
  const tags = new Set<string>(GROUP_TAGS);
  const known = (entry: string) => passportIds.has(entry) || tags.has(entry);
  const where = `${file} → visaPolicy`;

  const ids = new Set<string>();
  const lists: [string, { id: string; passports?: readonly string[]; appliesTo?: readonly string[]; lastVerified: string | null }[]][] = [
    ['groups', policy.groups],
    ['special', policy.special],
    ['concessions', policy.concessions ?? []],
  ];
  for (const [kind, rules] of lists) {
    for (const rule of rules) {
      if (ids.has(rule.id)) problems.push(`${where}.${kind}: id "${rule.id}" is used twice`);
      ids.add(rule.id);
      for (const entry of rule.passports ?? rule.appliesTo ?? []) {
        if (!known(entry)) problems.push(`${where}.${kind}.${rule.id}: "${entry}" is not a passport id or group tag`);
      }
      if (rule.lastVerified && rule.lastVerified > today) {
        problems.push(`${where}.${kind}.${rule.id}.lastVerified: ${rule.lastVerified} is in the future`);
      }
    }
  }
  // Special rules for other visas / residence: issuers are country ids or "schengen"; needsCheck ids exist.
  for (const c of policy.concessions ?? []) {
    for (const doc of c.acceptedDocuments) {
      if (doc.issuer !== 'schengen' && !passportIds.has(doc.issuer)) {
        problems.push(`${where}.concessions.${c.id}: document issuer "${doc.issuer}" is not a country id or "schengen"`);
      }
    }
    for (const pid of c.needsCheck) {
      if (!passportIds.has(pid)) problems.push(`${where}.concessions.${c.id}.needsCheck: "${pid}" is not a passport id`);
    }
  }
  if (!passportIds.has(dest.countryCode)) {
    problems.push(`${file} → countryCode: "${dest.countryCode}" is not an id in passports.json`);
  }

  // A passport may appear in at most one group per destination.
  for (const [pid, groups] of groupMembership(dest, passports)) {
    if (groups.length > 1) {
      problems.push(`${where}.groups: passport "${pid}" is in more than one group (${groups.join(', ')}). Each passport may be in only one.`);
    }
  }

  // needsCheck: known ids, no duplicates, and not also listed in a group or special rule.
  const seen = new Set<string>();
  for (const pid of dest.needsCheck) {
    if (!passportIds.has(pid)) problems.push(`${file} → needsCheck: "${pid}" is not a passport id`);
    if (seen.has(pid)) problems.push(`${file} → needsCheck: "${pid}" is listed twice`);
    seen.add(pid);
    const p = passports.find((x) => x.id === pid);
    if (!p) continue;
    const listed = [...policy.groups, ...policy.special].filter((r) =>
      r.passports.some((e) => e === p.id || (p.groups as string[]).includes(e)),
    );
    if (listed.length) {
      problems.push(`${file} → needsCheck: "${pid}" is also listed in ${listed.map((r) => r.id).join(', ')}. Remove it from one of them.`);
    }
  }
  if (policy.default.lastVerified && policy.default.lastVerified > today) {
    problems.push(`${where}.default.lastVerified: ${policy.default.lastVerified} is in the future`);
  }
}

/* ---------- Small helpers used by pages ---------- */

/** The rule for one passport at one destination (special → groups → default). */
export function getRule(dest: Destination, passport: Passport): ResolvedRule {
  return resolveRule(dest, passport, todayIso());
}

/** Concessions ("Other visas or residence") that can apply to this passport at this destination. */
export function getConcessions(dest: Destination, passport: Passport) {
  return concessionsFor(dest, passport, todayIso());
}

/** "United Kingdom passport holders" (or a document's own label). */
export function holderLabel(passport: Pick<Passport, 'name' | 'holderLabel'>): string {
  return passport.holderLabel ?? `${passport.name} passport holders`;
}

/** Passport overview page: /united-kingdom-passport/ */
export function passportPath(passport: Pick<Passport, 'slug'>): string {
  return `/${passport.slug}-passport/`;
}

/** Destination overview page: /japan/ */
export function destinationPath(dest: Pick<Destination, 'id'>): string {
  return `/${dest.id}/`;
}

/** Passport + destination page: /united-kingdom-passport/japan/ */
export function pairPath(passport: Pick<Passport, 'slug'>, dest: Pick<Destination, 'id'>): string {
  return `/${passport.slug}-passport/${dest.id}/`;
}
