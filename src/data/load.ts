/**
 * Loads and CHECKS all data in /data.
 *
 * Used by every page at build time and by "npm run check-data".
 * If anything is wrong, it throws one error listing every problem found,
 * which stops the build. Nothing half-broken is ever published.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { z } from 'zod';
import {
  DestinationSchema,
  PassportsFileSchema,
  UpdatesFileSchema,
  type BorderReport,
  type Destination,
  type Passport,
  type Rule,
  type RuleChange,
} from './schema.ts';

/** The /data folder. Commands are always run from the project folder. */
const DATA_DIR = join(process.cwd(), 'data');

export interface SiteData {
  passports: Passport[];
  destinations: Destination[];
  /** Newest first. */
  ruleChanges: RuleChange[];
  /** Newest first. */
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

/** Load everything, check everything. Throws if anything is wrong. */
export function loadData(): SiteData {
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

    // Every passport needs a rule, and every rule must be for a known passport.
    for (const id of passportIds) {
      if (!dest.rules[id]) problems.push(`${file} → rules: missing a rule for passport "${id}"`);
    }
    for (const [id, rule] of Object.entries(dest.rules)) {
      if (!passportIds.has(id)) {
        problems.push(`${file} → rules.${id}: "${id}" is not a passport id in passports.json`);
      }
      if (rule.lastVerified && rule.lastVerified > today) {
        problems.push(`${file} → rules.${id}.lastVerified: ${rule.lastVerified} is in the future`);
      }
    }
    if (dest.lastVerified && dest.lastVerified > today) {
      problems.push(`${file} → lastVerified: ${dest.lastVerified} is in the future`);
    }
    destinations.push(dest);
  }

  if (destinations.length === 0 && problems.length === 0) {
    problems.push('data/destinations/ has no country files');
  }

  // 3. updates.json (rule changes and traveller reports)
  let ruleChanges: RuleChange[] = [];
  let borderReports: BorderReport[] = [];
  const updatesRaw = readJson('updates.json', problems);
  if (updatesRaw !== undefined) {
    const result = UpdatesFileSchema.safeParse(updatesRaw);
    if (!result.success) {
      problems.push(...describeIssues('updates.json', result.error));
    } else {
      const known = new Set(destinations.map((d) => d.id));
      const all = [...result.data.ruleChanges, ...result.data.borderReports];
      for (const item of all) {
        if (!known.has(item.destinationId)) {
          problems.push(`updates.json: "${item.destinationId}" is not a destination file in data/destinations/`);
        }
        if (item.date > today) problems.push(`updates.json: date ${item.date} is in the future`);
      }
      const newestFirst = <T extends { date: string }>(a: T, b: T) => b.date.localeCompare(a.date);
      ruleChanges = [...result.data.ruleChanges].sort(newestFirst);
      borderReports = [...result.data.borderReports].sort(newestFirst);
    }
  }

  if (problems.length > 0) {
    throw new Error(
      `\n\nDATA CHECK FAILED: ${problems.length} problem(s) in /data:\n\n  • ` +
        problems.join('\n  • ') +
        '\n\nFix these in the JSON files and run the command again.\n',
    );
  }

  destinations.sort((a, b) => a.name.localeCompare(b.name));
  return { passports, destinations, ruleChanges, borderReports };
}

/* ---------- Small helpers used by pages ---------- */

export function getRule(dest: Destination, passportId: string): Rule {
  const rule = dest.rules[passportId];
  // loadData() already guarantees every rule exists, so this never happens.
  if (!rule) throw new Error(`No rule for ${passportId} in ${dest.id}`);
  return rule;
}

/** Link to a passport + destination page, e.g. /hong-kong-passport/japan/ */
export function pairPath(passport: Passport, dest: Destination): string {
  return `/${passport.slug}/${dest.id}/`;
}
