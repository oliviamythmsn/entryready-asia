/**
 * npm run test:monitor  — offline tests for the source monitor (no internet, no API key).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { changedExcerpt, extractText } from './monitor/extract.ts';
import { compareHash } from './monitor/snapshots.ts';
import { applyEdits } from './monitor/edits.ts';
import { collectSources } from './monitor/sources.ts';

let failed = 0;
const check = (name: string, ok: boolean, extra = '') => {
  console.log(`${ok ? '✓' : '✕'} ${name}${extra ? `  ${extra}` : ''}`);
  if (!ok) failed++;
};

// 1. Extraction keeps the main content and drops page furniture.
const page = (body: string, updated: string) => `<!doctype html><html><head><title>t</title><script>var x=1</script></head><body>
<header>Ministry of Foreign Affairs</header><nav><a>Home</a><a>About</a></nav>
<div class="cookie-banner">We use cookies</div><div class="ad-slot">Buy now</div>
<main><h1>Visa exemption</h1><p>Nationals of the following countries may enter without a visa.</p>
${body}<p>Last updated: ${updated}</p></main><footer>© 2026 Ministry</footer></body></html>`;
const a = extractText(page('<p>Stay: up to 90 days.</p><ul><li>Germany</li><li>France</li></ul>', '1 November 2026'));
check('keeps main text', a.includes('Visa exemption') && a.includes('up to 90 days') && a.includes('France'));
check('drops nav, header, footer, cookie banner, ads, scripts', !/Home|Ministry of Foreign|cookies|Buy now|var x|© 2026/.test(a), JSON.stringify(a));

// 2. A page that only changed its "Last updated" date is not a change.
const b = extractText(page('<p>Stay: up to 90 days.</p><ul><li>Germany</li><li>France</li></ul>', '28 November 2026'));
check('ignores "Last updated" date changes', compareHash(a) === compareHash(b));

// 3. Real changes are detected, including dates inside rule text.
const c = extractText(page('<p>Stay: up to 30 days.</p><ul><li>Germany</li><li>France</li></ul>', '28 November 2026'));
check('detects a changed stay length', compareHash(a) !== compareHash(c));
const ex = changedExcerpt(a, c);
check('excerpt has only the changed lines', ex.removed.join() === 'Stay: up to 90 days.' && ex.added.join() === 'Stay: up to 30 days.', JSON.stringify(ex.removed.concat(ex.added)));
check('the change counts as relevant', ex.relevant);
const d1 = extractText(page('<p>This scheme applies until 31 December 2026.</p>', 'x'));
const d2 = extractText(page('<p>This scheme applies until 31 December 2027.</p>', 'x'));
check('detects a changed end date in rule text', compareHash(d1) !== compareHash(d2));
const n1 = extractText(page('<p>Stay: up to 90 days.</p><p>Office party photos</p>', 'x'));
const n2 = extractText(page('<p>Stay: up to 90 days.</p><p>Office picnic photos</p>', 'x'));
check('an unrelated text change is not "relevant"', !changedExcerpt(n1, n2).relevant);

// 4. Sources are collected with the entries that cite them.
const sources = collectSources();
const mofa = sources.find((s) => s.url.includes('mofa.go.jp/j_info/visit/visa/short/novisa'));
check('collects sources with their references', sources.length > 20 && Boolean(mofa?.refs.some((r) => r.path === 'visaPolicy.groups[id=visa-free-90]')), `${sources.length} sources`);

// 5. Edits: verified forced to false, bad edits rolled back, verification fields refused.
const file = 'data/destinations/japan.json';
const original = readFileSync(file, 'utf8');
try {
  const ok = applyEdits(
    [
      { file, path: 'visaPolicy.groups[id=visa-free-90].maxStayDays', op: 'set', value: '60', reason: 'test' },
      { file, path: 'visaPolicy.groups[id=visa-free-90].verified', op: 'set', value: 'true', reason: 'test' },
      { file, path: 'arrivalCard.windowText', op: 'set', value: '"Test text."', reason: 'test' },
    ],
    [file],
  );
  const j = JSON.parse(readFileSync(file, 'utf8'));
  const g = j.visaPolicy.groups.find((x: { id: string }) => x.id === 'visa-free-90');
  check('applies a valid edit', ok.applied.length === 2 && g.maxStayDays === 60 && j.arrivalCard.windowText === 'Test text.');
  check('edited rule is "verified": false and lastVerified null', g.verified === false && g.lastVerified === null && j.lastVerified === null);
  check('refuses to edit "verified"', ok.rejected.some((r) => r.edit.path.endsWith('.verified')));
  writeFileSync(file, original);

  const bad = applyEdits([{ file, path: 'visaPolicy.groups[id=visa-free-90].status', op: 'set', value: '"bogus"', reason: 'test' }], [file]);
  check('rolls back an edit that fails the data checks', Boolean(bad.checkError) && readFileSync(file, 'utf8') === original);
  const dup = applyEdits([{ file, path: 'visaPolicy.groups[id=visa-free-15].passports', op: 'add', value: '"gb"', reason: 'test' }], [file]);
  check('rolls back a passport placed in two groups', Boolean(dup.checkError?.includes('more than one group')) && readFileSync(file, 'utf8') === original);
  const other = applyEdits([{ file: 'data/destinations/thailand.json', path: 'transit', op: 'set', value: '"x"', reason: 'test' }], [file]);
  check('refuses files that do not cite the source', other.rejected.length === 1 && !other.applied.length);
} finally {
  writeFileSync(file, original);
}

console.log(failed ? `\n${failed} test(s) failed` : '\nAll monitor tests passed.');
process.exit(failed ? 1 : 0);
