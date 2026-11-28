/**
 * RSS feed of rule changes: /rule-changes/rss.xml
 * Feed readers (and later, email alert tools) can subscribe to it. Built from data/changes.json.
 */
import type { APIRoute } from 'astro';
import { loadData } from '../../data/load.ts';
import { SITE_NAME } from '../../config.ts';

const xml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export const GET: APIRoute = ({ site }) => {
  const { ruleChanges, destinations } = loadData();
  const page = new URL('/rule-changes/', site).href;
  const nameOf = (id: string) => destinations.find((d) => d.id === id)?.name ?? id;
  const items = ruleChanges
    .map((c) => {
      const link = `${page}?country=${c.country}#${c.id}`;
      const note = c.verified ? '' : ' (Not yet verified: check the official source.)';
      return `    <item>
      <title>${xml(`${nameOf(c.country)}: ${c.title}`)}</title>
      <link>${xml(link)}</link>
      <guid isPermaLink="false">${xml(`entryready-asia-change-${c.id}`)}</guid>
      <pubDate>${new Date(`${c.date}T00:00:00Z`).toUTCString()}</pubDate>
      <category>${xml(nameOf(c.country))}</category>
      <description>${xml(`${c.detail}${note} Official source: ${c.sourceUrl}`)}</description>
    </item>`;
    })
    .join('\n');
  const body = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>${xml(`${SITE_NAME}: rule changes`)}</title>
    <link>${xml(page)}</link>
    <atom:link href="${xml(new URL('/rule-changes/rss.xml', site).href)}" rel="self" type="application/rss+xml" />
    <description>Changes to entry rules for travel in Asia, with official sources. Independent guide, not a government service.</description>
    <language>en</language>
${items}
  </channel>
</rss>
`;
  return new Response(body, { headers: { 'Content-Type': 'application/rss+xml; charset=utf-8' } });
};
