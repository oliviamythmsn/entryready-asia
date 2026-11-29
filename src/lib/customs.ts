/**
 * Groups a country's customs notes for the "At the border" step:
 *   "Don't bring" (banned / not allowed), "Declare" (declare / limits), "Bring paperwork"
 *   (permits, certificates, prescriptions), and "Good to know" for anything else.
 * Grouping is by keywords in our own notes, so a new note lands in the right group
 * as long as it uses plain words like "banned", "declare" or "permit".
 */
const RULES: { title: string; test: RegExp }[] = [
  { title: 'Declare', test: /\bdeclar/i },
  { title: "Don't bring", test: /\b(banned|not allowed|prohibited|forbidden|illegal|death penalty|confiscat)/i },
  { title: 'Bring paperwork', test: /\b(permit|certificate|prescription|doctor|letter|import|licen[cs]e|document)/i },
];

export function groupCustoms(notes: string[]): { title: string; items: string[] }[] {
  const order = ["Don't bring", 'Declare', 'Bring paperwork', 'Good to know'];
  const groups = new Map<string, string[]>(order.map((t) => [t, []]));
  for (const n of notes) {
    const hit = RULES.find((r) => r.test.test(n));
    groups.get(hit ? hit.title : 'Good to know')!.push(n);
  }
  return order.map((title) => ({ title, items: groups.get(title)! })).filter((g) => g.items.length > 0);
}
