/**
 * sitemap.xml: tells search engines about every page.
 * Generated at build time from the data, so new countries/passports are added automatically.
 */
import type { APIRoute } from 'astro';
import { loadData, pairPath, passportPath, destinationPath } from '../data/load.ts';

export const GET: APIRoute = ({ site }) => {
  const { passports, destinations } = loadData();
  const paths = ['/', '/arrival-cards/', '/my-trip/', '/rule-changes/', '/other-visas-and-residence/', '/passports/', '/about/'];
  for (const d of destinations) paths.push(destinationPath(d));
  for (const p of passports) paths.push(passportPath(p));
  for (const p of passports) for (const d of destinations) paths.push(pairPath(p, d));

  const urls = paths
    .map((path) => `  <url><loc>${new URL(path, site).href}</loc></url>`)
    .join('\n');
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
  return new Response(xml, { headers: { 'Content-Type': 'application/xml' } });
};
