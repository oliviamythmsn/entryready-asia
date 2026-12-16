/**
 * Groups a country's customs notes for the "At the border" step:
 *   "Don't bring" (banned / not allowed), "Declare" (declare / limits), "Bring paperwork"
 *   (permits, certificates, prescriptions), and "Good to know" for anything else.
 * Grouping is by keywords in our own notes, so a new note lands in the right group
 * as long as it uses plain words like "banned", "declare" or "permit".
 */
const RULES: { title: string; test: RegExp }[] = [
  { title: 'Declare', test: /\bdeclar/i },
  { title: "Don't bring", test: /\b(banned|not allowed|cannot be brought|prohibited|forbidden|illegal|death penalty|confiscat)/i },
  { title: 'Bring paperwork', test: /\b(permit|permission|certificate|prescription|doctor|letter|import|licen[cs]e|document)/i },
];

/** One customs note. A sourced note has its own official link and check (verified/lastVerified). */
export interface CustomsNote {
  text: string;
  source: { url: string; verified: boolean; lastVerified: string | null } | null;
}
type CustomsInput = string | { text: string; sourceUrl: string; verified: boolean; lastVerified: string | null };
export const customsText = (n: CustomsInput) => (typeof n === 'string' ? n : n.text);

export function groupCustoms(notes: readonly CustomsInput[]): { title: string; items: CustomsNote[] }[] {
  const order = ["Don't bring", 'Declare', 'Bring paperwork', 'Good to know'];
  const groups = new Map<string, CustomsNote[]>(order.map((t) => [t, []]));
  for (const raw of notes) {
    const n: CustomsNote =
      typeof raw === 'string'
        ? { text: raw, source: null }
        : { text: raw.text, source: { url: raw.sourceUrl, verified: raw.verified, lastVerified: raw.lastVerified } };
    // "cannot be brought in" counts as "Don't bring"; it is checked before "permit" words.
    const hit = RULES.find((r) => r.test.test(n.text));
    groups.get(hit ? hit.title : 'Good to know')!.push(n);
  }
  return order.map((title) => ({ title, items: groups.get(title)! })).filter((g) => g.items.length > 0);
}
