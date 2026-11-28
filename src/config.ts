/**
 * Site-wide settings. This is the ONE place to change the site name,
 * the public address and the "report a wrong rule" email.
 */

/** Name shown in the header, page titles and social previews. (Working name.) */
export const SITE_NAME = 'EntryReady Asia';

/**
 * Public address of the site, without a slash at the end.
 * If the site moves to another address, replace this with your real address
 * (for example your own domain later).
 */
export const SITE_URL = 'https://entryready-asia.oliviamythmsn.workers.dev';

/**
 * Email address for "Report a wrong rule". It is shown publicly on every country page.
 * TODO (before launch): replace this placeholder with a real address you check.
 */
export const REPORT_EMAIL = 'report@example.com';

/** Short tagline used on the home page and in social previews. */
export const TAGLINE =
  'Visa rules, arrival cards and passport checks for travel in Asia, with the official source next to every rule.';

/**
 * Hero heading on the home page. {count} is replaced by the number of countries.
 * Only claim what is true: e.g. don't say "checked every day" until the daily
 * source check actually runs, or "verified" until the rules are verified.
 */
export const HERO_HEADING = 'Entry rules for {count} Asian countries, with the official source next to every rule';
export const HERO_SUBHEADING =
  'Pick your passport to see visas, arrival cards and passport checks for each country, then plan a trip with a dated checklist.';

/** Set to the store links once the app exists. While null, the buttons say "Coming soon". */
export const APP_STORE_URL: string | null = null;
export const GOOGLE_PLAY_URL: string | null = null;

/** Passports shown first in the passport picker ("Popular"), in this order. */
export const POPULAR_PASSPORTS = ['hk', 'cn', 'in', 'ph', 'id', 'my', 'sg', 'jp', 'kr', 'tw', 'th', 'vn', 'gb', 'us', 'au', 'ca', 'de', 'fr'];
