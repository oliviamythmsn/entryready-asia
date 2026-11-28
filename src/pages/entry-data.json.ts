/**
 * /entry-data.json: the same compact data the home page embeds (passports + each destination's
 * policy lists), as one cached file. Country pages fetch it only when needed: when the visitor
 * has saved other visas / residence cards, or opens the guided steps.
 */
import { loadData } from '../data/load.ts';
import { buildClientData } from '../data/planner-data.ts';

export function GET() {
  return new Response(JSON.stringify(buildClientData(loadData())), {
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}
