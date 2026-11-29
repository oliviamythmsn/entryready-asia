// Astro settings. The site is fully static: "npm run build" turns everything
// into plain HTML/CSS/JS files in the dist/ folder, which Cloudflare Pages
// serves for free. There is no server and no database.
import { defineConfig } from 'astro/config';
import { SITE_URL, REPORT_EMAIL, REQUIRE_CONTACT_EMAIL_IN_PRODUCTION, isPlaceholderEmail } from './src/config.ts';

// PRODUCTION MODE = the live deploy: Cloudflare Workers Builds (WORKERS_CI=1) or `npm run build:prod`.
// In production the build stops if the contact email in src/config.ts is still empty or a placeholder.
const production = process.env.WORKERS_CI === '1' || process.env.ENTRYREADY_PRODUCTION === '1';
const contactEmailCheck = {
  name: 'contact-email-check',
  hooks: {
    'astro:build:start': () => {
      // A placeholder like report@example.com must never go live (always checked in production).
      if (production && /example\.com/i.test(REPORT_EMAIL)) {
        throw new Error(`REPORT_EMAIL in src/config.ts is "${REPORT_EMAIL}" (example.com placeholder). Set a real address or leave it empty.`);
      }
      // Optional stricter check: require a real address at all (off for now, see src/config.ts).
      if (production && REQUIRE_CONTACT_EMAIL_IN_PRODUCTION && isPlaceholderEmail(REPORT_EMAIL)) {
        throw new Error(
          `REPORT_EMAIL in src/config.ts is "${REPORT_EMAIL}". Set a real contact address before deploying (production build stopped).`,
        );
      }
    },
  },
};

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
  integrations: [contactEmailCheck],
});
