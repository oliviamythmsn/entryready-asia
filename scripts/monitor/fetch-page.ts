/**
 * Downloads one source page and turns it into readable text.
 * Returns a "failure" (blocked, PDF-only, empty JavaScript page…) instead of throwing,
 * so the run continues and the page goes on the weekly "check manually" list.
 */
import { extractText, tidy } from './extract.ts';

export type FetchResult =
  | { ok: true; text: string; contentType: string; finalUrl: string }
  | { ok: false; reason: string; detail: string };

const USER_AGENT = 'EntryReadyAsia-SourceMonitor/1.0 (independent travel guide; checks official pages once a day)';
const MAX_BYTES = 5_000_000;

export async function fetchPage(url: string): Promise<FetchResult> {
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const res = await fetch(url, {
        redirect: 'follow',
        signal: AbortSignal.timeout(30_000),
        headers: { 'User-Agent': USER_AGENT, Accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.5' },
      });
      const type = (res.headers.get('content-type') ?? '').toLowerCase();
      if (res.status === 401 || res.status === 403 || res.status === 429 || res.status === 503) {
        return { ok: false, reason: 'blocked', detail: `HTTP ${res.status}: the site refused automated visits` };
      }
      if (!res.ok) return { ok: false, reason: 'http-error', detail: `HTTP ${res.status}` };
      if (type.includes('pdf')) return { ok: false, reason: 'pdf', detail: 'PDF document: check by hand' };
      if (!type.includes('html') && !type.includes('text/plain') && type !== '') {
        return { ok: false, reason: 'not-html', detail: `Content type "${type}"` };
      }
      const buf = await res.arrayBuffer();
      if (buf.byteLength > MAX_BYTES) return { ok: false, reason: 'too-large', detail: `${buf.byteLength} bytes` };
      const raw = new TextDecoder('utf-8').decode(buf);
      const text = type.includes('text/plain') ? tidy(raw) : extractText(raw);
      if (text.length < 200) {
        return { ok: false, reason: 'no-text', detail: 'Almost no readable text (the page may need JavaScript)' };
      }
      return { ok: true, text, contentType: type, finalUrl: res.url };
    } catch (err) {
      if (attempt === 2) {
        const name = (err as Error).name;
        return { ok: false, reason: 'unreachable', detail: name === 'TimeoutError' ? 'Timed out after 30 s' : `${name}: ${(err as Error).message}` };
      }
      await new Promise((r) => setTimeout(r, 3000));
    }
  }
  return { ok: false, reason: 'unreachable', detail: 'Unknown error' };
}
