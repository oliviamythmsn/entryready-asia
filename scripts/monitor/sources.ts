/**
 * Collects every official source URL in /data and records WHERE each one is used,
 * so the monitor can tell Claude (and you) which data entries a page change may affect.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

export interface SourceRef {
  /** e.g. "data/destinations/japan.json" */
  file: string;
  /** Path inside the file, e.g. "visaPolicy.groups[id=visa-free-90]" or "arrivalCard" */
  path: string;
  country: string;
  /** "rule" = a visa rule object; "country" = country-level facts (arrival card, customs, …) */
  kind: 'rule' | 'country';
}

export interface Source {
  url: string;
  /** Human-readable title (from the sources list, or built from the reference). */
  title: string;
  refs: SourceRef[];
}

/** Strip the #fragment so the same page is only fetched once. */
const clean = (url: string) => url.split('#')[0]!;

export function collectSources(root = process.cwd()): Source[] {
  const byUrl = new Map<string, Source>();
  const add = (url: string, title: string, ref: SourceRef) => {
    const key = clean(url);
    const s = byUrl.get(key) ?? { url: key, title, refs: [] };
    if (!byUrl.has(key)) byUrl.set(key, s);
    if (!s.refs.some((r) => r.file === ref.file && r.path === ref.path)) s.refs.push(ref);
  };

  const dir = join(root, 'data', 'destinations');
  for (const name of readdirSync(dir).filter((f) => f.endsWith('.json')).sort()) {
    const file = `data/destinations/${name}`;
    const d = JSON.parse(readFileSync(join(dir, name), 'utf8'));
    const country = d.name as string;
    (d.sources ?? []).forEach((s: { title: string; url: string }, i: number) =>
      add(s.url, `${country}: ${s.title}`, { file, path: `sources[${i}]`, country, kind: 'country' }),
    );
    if (d.arrivalCard?.officialUrl) {
      add(d.arrivalCard.officialUrl, `${country}: ${d.arrivalCard.name || 'arrival card'}`, { file, path: 'arrivalCard', country, kind: 'country' });
    }
    const policy = d.visaPolicy ?? {};
    for (const kind of ['special', 'groups', 'concessions'] as const) {
      for (const r of policy[kind] ?? []) {
        add(r.sourceUrl, `${country}: ${r.label ?? r.id}`, { file, path: `visaPolicy.${kind}[id=${r.id}]`, country, kind: 'rule' });
      }
    }
    if (policy.default) add(policy.default.sourceUrl, `${country}: everyone else`, { file, path: 'visaPolicy.default', country, kind: 'rule' });
    if (d.returningResident) {
      add(d.returningResident.sourceUrl, `${country}: returning residents`, { file, path: 'returningResident', country, kind: 'rule' });
    }
  }
  return [...byUrl.values()];
}
