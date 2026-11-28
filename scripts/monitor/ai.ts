/**
 * Asks Claude what changed on an official page and how our data may need to change.
 *
 * Cost control (see also monitor.ts): this is only called when a page's text really
 * changed AND the changed lines look relevant; only the changed lines plus a little
 * context are sent; the fixed instructions + passport list are cached between calls.
 *
 * The API key is read by the SDK from the ANTHROPIC_API_KEY environment variable
 * (a GitHub secret in Actions). It is never written in code.
 */
import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { z } from 'zod';
import type { Source } from './sources.ts';
import type { Excerpt } from './extract.ts';

/** Model can be changed with the MONITOR_MODEL environment variable. */
export const MODEL = process.env.MONITOR_MODEL || 'claude-opus-5-5';

export const AnalysisSchema = z.object({
  /** false = cosmetic or unrelated to entry rules (no pull request is opened). */
  meaningful: z.boolean(),
  /** Plain-English summary of what changed, for a non-specialist. */
  summary: z.string(),
  confidence: z.enum(['low', 'medium', 'high']),
  affectedFields: z.array(z.object({ file: z.string(), path: z.string(), reason: z.string() })),
  /** Suggested edits. value is JSON text, e.g. "30", "\"New text\"", "[\"gb\",\"us\"]". */
  edits: z.array(
    z.object({
      file: z.string(),
      path: z.string(),
      op: z.enum(['set', 'add', 'remove']),
      value: z.string(),
      reason: z.string(),
    }),
  ),
  notesForReviewer: z.string(),
});
export type Analysis = z.infer<typeof AnalysisSchema>;

export type AnalysisResult =
  | { ok: true; analysis: Analysis; model: string; usage: { input: number; output: number; cacheRead: number } }
  | { ok: false; reason: string };

function systemPrompt(passportList: string): string {
  return `You help maintain EntryReady Asia, an independent travel website listing entry requirements (visas, arrival cards, passport validity, customs, transit) for Asian destinations. Trust is the site's core value: every rule cites an official source, and a human verifies every rule before it is marked verified.

A daily job noticed that the readable text of an official source page changed. You receive the old and new text around the changes, and the data entries on our site that cite this page.

Decide whether the change matters for travellers' entry requirements. Navigation, layout, news items about other topics, contact details and reworded text with the same meaning are not meaningful. Changes to who needs a visa, permitted stay, fees, arrival-card rules, validity rules, documents required, start or end dates of schemes, customs rules or transit rules are meaningful.

Then write:
- summary: what changed, in plain English a non-specialist understands, 2-5 sentences. Quote the key new wording briefly. Say if something is ambiguous.
- affectedFields: which of the given data entries may be affected (file and path exactly as given) and why.
- edits: concrete suggested edits, only where the new text clearly supports them. Otherwise leave edits empty and explain in notesForReviewer.

Edit format (file must be one of the given files; path addresses a field inside it, using the same notation as the references):
- {"op":"set","path":"visaPolicy.groups[id=visa-free-90].maxStayDays","value":"30"}  (value is JSON)
- {"op":"add","path":"visaPolicy.groups[id=visa-free-90].passports","value":"\\"in\\""}  (adds one item to a list)
- {"op":"remove","path":"visaPolicy.groups[id=visa-free-90].passports","value":"\\"in\\""}
- Arrival card window: arrivalCard.window, a whole JSON object, NEVER converting days into hours or hours into days: {"type":"calendar_days","days":3,"includesArrivalDay":true|false|null,"anchor":"arrival"|"departure","systemTimezone":null} if the site says days (includesArrivalDay null unless the text says whether the arrival day counts), or {"type":"exact_hours","hours":72,"anchor":"arrival"|"departure"} if it says hours. Also arrivalCard.officialWording (the window sentence copied word for word from the new text).
- Country-level fields: arrivalCard.name, arrivalCard.officialUrl, arrivalCard.notes, passportValidityMonths, onwardTicket.rule, onwardTicket.notes, proofOfFunds, accommodationProof, customs (whole list), transit.
- Returning residents (foreigners who live in the destination): returningResident.actionText, returningResident.reEntryPermit, returningResident.arrivalCard, returningResident.notes.
- Rule fields: status (visa_free | evisa | visa_on_arrival | online_permit | visa_required | citizen | check_with_embassy), maxStayDays (number or null), actionText, notes, expiresOn ("YYYY-MM-DD" or null), passports (ids or group tags: eu, schengen, eea, asean, gcc, commonwealth).
Never edit "verified", "lastVerified" or "id": a human verifies every change. Use passport ids only from this list:
${passportList}

Be conservative: a wrong edit is worse than none, because travellers rely on this data.`;
}

export async function analyseChange(input: {
  source: Source;
  excerpt: Excerpt;
  references: string;
  passportList: string;
  today: string;
}): Promise<AnalysisResult> {
  if (!process.env.ANTHROPIC_API_KEY) return { ok: false, reason: 'No ANTHROPIC_API_KEY set, so no AI summary was made.' };
  const client = new Anthropic();
  const { source, excerpt } = input;
  const user = `Source page: ${source.url}
Title: ${source.title}
Today: ${input.today}

Data entries on our site that cite this page:
${input.references}

OLD text around the changes ("…" separates regions):
<old>
${excerpt.oldExcerpt || '(no lines removed)'}
</old>

NEW text around the changes:
<new>
${excerpt.newExcerpt || '(no lines added)'}
</new>`;

  try {
    const response = await client.beta.messages.parse({
      model: MODEL,
      max_tokens: 16000,
      // If the request is declined by a safety classifier, re-run it on Anthropic's recommended fallback model.
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'medium', format: betaZodOutputFormat(AnalysisSchema) },
      system: [{ type: 'text', text: systemPrompt(input.passportList), cache_control: { type: 'ephemeral' } }],
      messages: [{ role: 'user', content: user }],
    });
    if (response.stop_reason === 'refusal') return { ok: false, reason: 'Claude declined to analyse this page.' };
    if (response.stop_reason === 'max_tokens') return { ok: false, reason: 'The answer was cut off (max_tokens).' };
    if (!response.parsed_output) return { ok: false, reason: 'Claude returned an answer that did not match the expected format.' };
    return {
      ok: true,
      analysis: response.parsed_output,
      model: response.model,
      usage: {
        input: response.usage.input_tokens,
        output: response.usage.output_tokens,
        cacheRead: response.usage.cache_read_input_tokens ?? 0,
      },
    };
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError) return { ok: false, reason: 'The API key was rejected (check the ANTHROPIC_API_KEY secret).' };
    if (err instanceof Anthropic.RateLimitError) return { ok: false, reason: 'Rate limited by the API; it will be retried tomorrow.' };
    if (err instanceof Anthropic.APIError) return { ok: false, reason: `API error ${err.status}: ${err.message}` };
    return { ok: false, reason: `Could not reach the API: ${(err as Error).message}` };
  }
}
