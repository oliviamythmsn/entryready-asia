/**
 * Saved copies of each source page's readable text, in /monitor/snapshots/.
 * Two small files per page (no shared index file, so separate pull requests never conflict):
 *   <slug>.txt   the readable text (what diffs are made from)
 *   <slug>.json  { url, hash, savedOn } — hash of the text with page-metadata lines removed
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { normaliseForCompare, sha256 } from './extract.ts';

export const SNAPSHOT_DIR = 'monitor/snapshots';

export interface Snapshot {
  url: string;
  hash: string;
  savedOn: string;
  text: string;
}

/** Readable, stable file name for a URL, e.g. "www-mofa-go-jp-j-info-visit-visa-index-1a2b3c4d". */
export function slugFor(url: string): string {
  const u = new URL(url);
  const base = `${u.hostname}${u.pathname}`.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 70);
  return `${base}-${createHash('sha1').update(url).digest('hex').slice(0, 8)}`;
}

export function readSnapshot(url: string, root = process.cwd()): Snapshot | null {
  const slug = slugFor(url);
  const meta = join(root, SNAPSHOT_DIR, `${slug}.json`);
  const txt = join(root, SNAPSHOT_DIR, `${slug}.txt`);
  if (!existsSync(meta) || !existsSync(txt)) return null;
  const m = JSON.parse(readFileSync(meta, 'utf8'));
  return { url: m.url, hash: m.hash, savedOn: m.savedOn, text: readFileSync(txt, 'utf8') };
}

/** Writes both files and returns their paths (relative to the project). */
export function writeSnapshot(url: string, text: string, today: string, root = process.cwd()): string[] {
  mkdirSync(join(root, SNAPSHOT_DIR), { recursive: true });
  const slug = slugFor(url);
  const hash = compareHash(text);
  writeFileSync(join(root, SNAPSHOT_DIR, `${slug}.txt`), `${text}\n`);
  writeFileSync(join(root, SNAPSHOT_DIR, `${slug}.json`), `${JSON.stringify({ url, hash, savedOn: today }, null, 2)}\n`);
  return [`${SNAPSHOT_DIR}/${slug}.txt`, `${SNAPSHOT_DIR}/${slug}.json`];
}

/** Hash used to decide "did the page change?" (ignores page-metadata lines and whitespace). */
export const compareHash = (text: string) => sha256(normaliseForCompare(text));
