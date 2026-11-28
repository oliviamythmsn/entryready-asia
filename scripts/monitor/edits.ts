/**
 * Applies Claude's suggested edits to the data files, safely.
 *
 * - Paths look like "visaPolicy.groups[id=visa-free-90].maxStayDays" or "arrivalCard.notes".
 * - Only fields in ALLOWED can be changed; "verified", "lastVerified" and "id" never can.
 * - THE VERIFIED-DATA RULE: every rule object an edit touches gets "verified": false and
 *   "lastVerified": null; a country-level edit sets the country's "lastVerified" to null.
 * - After editing, the full data checks run (schema, duplicates, every passport resolves).
 *   If they fail, the files are put back exactly as they were and the reason is reported.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import type { Analysis } from './ai.ts';

type Edit = Analysis['edits'][number];
export interface EditOutcome {
  applied: Edit[];
  rejected: { edit: Edit; why: string }[];
  /** Data check failure that undid all edits, if any. */
  checkError: string | null;
  files: string[];
}

const RULE_FIELDS = new Set(['status', 'maxStayDays', 'actionText', 'notes', 'expiresOn', 'passports', 'label', 'sourceUrl', 'applyUrl']);
const COUNTRY_FIELDS = new Set([
  'arrivalCard.name', 'arrivalCard.officialUrl', 'arrivalCard.required', 'arrivalCard.window', 'arrivalCard.officialWording', 'arrivalCard.notes',
  'passportValidityMonths', 'onwardTicket.rule', 'onwardTicket.notes', 'proofOfFunds', 'accommodationProof', 'customs', 'transit',
]);

interface Target {
  /** The object holding the field. */
  parent: Record<string, unknown>;
  field: string;
  /** The rule object (for groups/special/concessions/default), or null for country-level fields. */
  rule: Record<string, unknown> | null;
}

/** Find the object and field a path points to, or explain why not. */
function resolve(doc: Record<string, unknown>, path: string): Target | string {
  const m = /^visaPolicy\.(groups|special|concessions)\[id=([a-z0-9-]+)\]\.([a-zA-Z]+)$/.exec(path);
  if (m) {
    const list = (doc.visaPolicy as Record<string, unknown[]>)[m[1]!] as Record<string, unknown>[] | undefined;
    const rule = list?.find((r) => r.id === m[2]);
    if (!rule) return `no ${m[1]} entry with id "${m[2]}"`;
    if (!RULE_FIELDS.has(m[3]!)) return `field "${m[3]}" cannot be edited automatically`;
    return { parent: rule, field: m[3]!, rule };
  }
  const d = /^visaPolicy\.default\.([a-zA-Z]+)$/.exec(path);
  if (d) {
    if (!RULE_FIELDS.has(d[1]!) || d[1] === 'passports') return `field "${d[1]}" cannot be edited automatically`;
    const rule = (doc.visaPolicy as Record<string, Record<string, unknown>>).default!;
    return { parent: rule, field: d[1]!, rule };
  }
  const r = /^returningResident\.(actionText|reEntryPermit|arrivalCard|notes)$/.exec(path);
  if (r) {
    const rule = doc.returningResident as Record<string, unknown>;
    return { parent: rule, field: r[1]!, rule };
  }
  if (COUNTRY_FIELDS.has(path)) {
    const parts = path.split('.');
    const parent = parts.length === 2 ? (doc[parts[0]!] as Record<string, unknown>) : doc;
    return { parent, field: parts[parts.length - 1]!, rule: null };
  }
  return `path "${path}" is not one the monitor may edit`;
}

export function applyEdits(edits: Edit[], allowedFiles: string[], root = process.cwd()): EditOutcome {
  const outcome: EditOutcome = { applied: [], rejected: [], checkError: null, files: [] };
  const originals = new Map<string, string>();
  const docs = new Map<string, Record<string, unknown>>();

  for (const edit of edits) {
    if (!allowedFiles.includes(edit.file)) {
      outcome.rejected.push({ edit, why: 'file is not one that cites this source' });
      continue;
    }
    if (/verified|lastVerified|\.id$/i.test(edit.path)) {
      outcome.rejected.push({ edit, why: 'verification fields are only changed by a human' });
      continue;
    }
    if (!docs.has(edit.file)) {
      const text = readFileSync(`${root}/${edit.file}`, 'utf8');
      originals.set(edit.file, text);
      docs.set(edit.file, JSON.parse(text));
    }
    const doc = docs.get(edit.file)!;
    const target = resolve(doc, edit.path);
    if (typeof target === 'string') {
      outcome.rejected.push({ edit, why: target });
      continue;
    }
    let value: unknown;
    try {
      value = JSON.parse(edit.value);
    } catch {
      outcome.rejected.push({ edit, why: `value is not valid JSON: ${edit.value}` });
      continue;
    }
    const current = target.parent[target.field];
    if (edit.op === 'set') {
      target.parent[target.field] = value;
    } else {
      if (!Array.isArray(current)) {
        outcome.rejected.push({ edit, why: `"${edit.op}" needs a list field` });
        continue;
      }
      if (edit.op === 'add') {
        if (!current.includes(value)) current.push(value);
      } else {
        const i = current.indexOf(value);
        if (i < 0) {
          outcome.rejected.push({ edit, why: `${JSON.stringify(value)} is not in the list` });
          continue;
        }
        current.splice(i, 1);
      }
    }
    // THE VERIFIED-DATA RULE: anything touched goes back to "not yet verified".
    if (target.rule) {
      target.rule.verified = false;
      target.rule.lastVerified = null;
    } else {
      doc.lastVerified = null;
      // The arrival card has its own verified flag too.
      const card = doc.arrivalCard as { verified?: boolean; lastVerified?: string | null } | undefined;
      if (edit.path.startsWith('arrivalCard.') && card) {
        card.verified = false;
        card.lastVerified = null;
      }
    }
    outcome.applied.push(edit);
  }

  if (!outcome.applied.length) return outcome;
  for (const [file, doc] of docs) writeFileSync(`${root}/${file}`, `${JSON.stringify(doc, null, 2)}\n`);
  outcome.files = [...docs.keys()];

  // Full data checks; undo everything if they fail.
  try {
    execFileSync('npx', ['tsx', 'scripts/check-data.ts', '--short'], { cwd: root, stdio: 'pipe' });
    execFileSync('npx', ['tsx', 'scripts/test-policies.ts'], { cwd: root, stdio: 'pipe' });
  } catch (err) {
    const e = err as { stdout?: Buffer; stderr?: Buffer; message: string };
    outcome.checkError = `${e.stderr?.toString() ?? ''}${e.stdout?.toString() ?? ''}`.replace(/\x1b\[[0-9;]*m/g, '').trim().slice(-1500) || e.message;
    for (const [file, text] of originals) writeFileSync(`${root}/${file}`, text);
    outcome.files = [];
  }
  return outcome;
}
