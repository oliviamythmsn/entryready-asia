// Astro settings. The site is fully static: "npm run build" turns everything
// into plain HTML/CSS/JS files in the dist/ folder, which Cloudflare Pages
// serves for free. There is no server and no database.
import { defineConfig } from 'astro/config';
import { SITE_URL } from './src/config.ts';

export default defineConfig({
  // The public address of the site. Used for the sitemap, canonical links and
  // social-media previews. Change it in src/config.ts once the site has a real domain.
  site: SITE_URL,
  output: 'static',
  // Every page lives in its own folder: /hong-kong-passport/japan/ (with a slash at the end).
  trailingSlash: 'always',
  build: { format: 'directory' },
  // Hide Astro's developer toolbar in "npm run dev" (it is never shown to visitors anyway).
  devToolbar: { enabled: false },
});
