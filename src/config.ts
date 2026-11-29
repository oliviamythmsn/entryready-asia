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
 * Email address for "Report a wrong rule" and "Contact". SET IT HERE (the one place).
 * Leave it empty until you have a real address: the contact links are then hidden.
 * With REQUIRE_CONTACT_EMAIL_IN_PRODUCTION on, a production build (Cloudflare, or `npm run build:prod`)
 * FAILS while this is empty or a placeholder such as report@example.com.
 */
export const REPORT_EMAIL = '';

/**
 * Switch for the production check above. OFF for now (owner's choice, 29 Nov 2026) so the site can
 * deploy before an email exists. Turn it ON (true) once REPORT_EMAIL is set.
 */
export const REQUIRE_CONTACT_EMAIL_IN_PRODUCTION = false;

/** True when REPORT_EMAIL is not a real address yet (empty, malformed or a placeholder). */
export const isPlaceholderEmail = (email: string) =>
  !email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || /@(example|test|localhost)\./i.test(email);

/** The address to show, or null while it is still a placeholder (links are hidden). */
export const CONTACT_EMAIL: string | null = isPlaceholderEmail(REPORT_EMAIL) ? null : REPORT_EMAIL;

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

/** Set to the store links once the app exists. While both are null, the app is not mentioned anywhere. */
export const APP_STORE_URL: string | null = null;
export const GOOGLE_PLAY_URL: string | null = null;

/** The most stops a trip can have. Used everywhere the limit is mentioned (home page, My trip, "Add to my trip"). */
export const MAX_TRIP_STOPS = 6;

/** Header extras, hidden until they exist. Turn on when ready. */
export const SHOW_LANGUAGE_MENU = false;
export const SHOW_APP_LINK = false;

/**
 * Keep the site out of search engines while it is being built (robots.txt says "Disallow: /"
 * and every page has <meta name="robots" content="noindex, nofollow">).
 * Set to false at launch.
 */
export const HIDE_FROM_SEARCH_ENGINES = true;
