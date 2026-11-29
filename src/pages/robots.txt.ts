/**
 * robots.txt. While HIDE_FROM_SEARCH_ENGINES is on (src/config.ts) it asks every search engine
 * to stay away; at launch it allows everything and points to the sitemap.
 */
import type { APIRoute } from 'astro';
import { HIDE_FROM_SEARCH_ENGINES } from '../config.ts';

export const GET: APIRoute = ({ site }) =>
  new Response(
    HIDE_FROM_SEARCH_ENGINES
      ? 'User-agent: *\nDisallow: /\n'
      : `User-agent: *\nAllow: /\n\nSitemap: ${new URL('/sitemap.xml', site).href}\n`,
    { headers: { 'Content-Type': 'text/plain' } },
  );
