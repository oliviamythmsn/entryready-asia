# CLAUDE.md: EntryReady Asia

Guidance for Claude (and any developer) working on this project. Read this first.

## What this is
EntryReady Asia (working name) is a static website that collects entry requirements for travel
in Asia: visa status by passport, official arrival-card links with filing windows, passport validity,
onward-ticket and proof rules, customs/medicine notes, transit notes, and a multi-country trip checklist.
**Trust is the core value.** Every rule shows its official source and a "last verified" date.

The owner is a beginner. Explain commands before running them, use plain language, and comment code.

## THE VERIFIED-DATA RULE (most important)
1. **Never set `"verified": true` or fill in a `lastVerified` date.** Only the owner does that,
   after checking the rule against the official source. This applies to rules AND to the
   country-level `lastVerified`.
2. When Claude adds or changes data (new country, new passport, a rule update), it must set
   `"verified": false` and `"lastVerified": null` on everything it touched, even if it was verified before.
3. The site must never present unverified data as verified. Anything not verified shows
   "Not yet verified, check the official source" (`src/components/VerifiedBadge.astro`).
   Do not weaken, hide or restyle this badge to be less visible.
4. Arrival-card links must go ONLY to official government sites. The build enforces this with
   `OFFICIAL_DOMAIN_SUFFIXES` in `src/data/schema.ts`. Only add a domain there if it is genuinely
   the government's (look-alike sites charge fees).
5. Every rule needs a `sourceUrl` pointing at the official page it came from.

## Stack and constraints
- Astro 7 (static output) + TypeScript (strict) + plain CSS. No UI framework; browser code is small vanilla TS.
- Data lives in JSON in `/data`, validated at build time with Zod. A typo must break the build.
- Near-zero cost: hosted free on Cloudflare as a static-assets Worker named `entryready-asia`
  (`wrangler.jsonc` serves `dist/`), live at https://entryready-asia.oliviamythmsn.workers.dev.
  Deploys run via Cloudflare Workers Builds connected to the GitHub repo (push to `main` = deploy).
  No server, no paid database.
- Mobile first. Accessible: real buttons/links/labels, visible focus, 44px tap targets, status chips
  always show text (never colour alone), good contrast.
- Design: white background, near-black text `#15171c`, one accent forest green `#2d6a4f` (hover `#1b4332`), light warm grey
  bands `#f4f2ee`, dark bands `#15171c`, thin borders `#e4e2de`. Headings Archivo 800 (line-height 1.05,
  slight negative letter-spacing); body Inter 16–17px. Radius 12px cards, 8px buttons/inputs. No
  gradients, no emoji, no heavy shadows. Tokens at the top of `src/styles/global.css`.
  Must look right at 360px, 720px and 1280px; no horizontal page scroll (tables scroll inside `.table-wrap`).
- Honesty in the UI: never claim features or checks that don't exist (no "checked daily", fake updates,
  live alerts or app downloads). Unbuilt features show "Coming soon". Hero text lives in `src/config.ts`.

## Commands
- `npm install`: install tools (first time only)
- `npm run dev`: local site at http://localhost:4321 (stop with `npx astro dev stop`)
- `npm run build`: build into `dist/` (fails on any data problem)
- `npm run check-data`: verification to-do list; `-- --ping` also tests that each link loads
- `npm run schema`: regenerate `data/*.schema.json` (editor autocomplete) after changing `schema.ts`
- `npx astro check`: TypeScript check
- `npm run deploy`: build + `wrangler deploy` (manual deploy; needs Cloudflare login/token)

## Data model
- `data/passports.json`: `{ passports: [{ id, name, slug, holderName }] }`
  - `id` short code used in rules ("hk"); `slug` used in URLs ("hong-kong-passport", must end in `-passport`);
    `holderName` used in sentences ("Hong Kong passport holders").
- `data/destinations/<id>.json`: one file per country; file name must equal `id`; `id` is the URL segment.
  - `id, name, mainCity`
  - `arrivalCard: { required, name, officialUrl (gov domain or null), fileWindowDays (or null), windowText }`
  - `passportValidityMonths` (0 = valid for whole stay)
  - `onwardTicket: { rule: "required" | "may_be_asked" | "not_required", notes }`
  - `proofOfFunds`, `accommodationProof`, `customs: string[]`, `transit`
  - `sources: [{ title, url }]`, `lastVerified` (YYYY-MM-DD or null, country-level facts)
  - `rules: { <passportId>: { status, maxStayDays (or null), actionText, notes, verified, lastVerified, sourceUrl } }`
  - `status` ∈ `visa_free | evisa | visa_on_arrival | online_permit | visa_required | citizen`
- Every destination must have a rule for every passport (checked in `src/data/load.ts`).
- Field rules: `src/data/schema.ts`. Strict objects: unknown/misspelled keys fail the build.

## Code map
- `src/config.ts`: site name, public URL, report email (one place)
- `src/data/schema.ts`: Zod rules + TS types + official-domain list
- `src/data/load.ts`: reads and validates all JSON; cross-file checks; `pairPath()` builds URLs
- `src/lib/`: pure logic, no DOM (reusable for email reminders, tests, a future API)
  - `dates.ts` (UTC calendar-day maths), `status.ts` (labels/tones), `validity.ts`, `checklist.ts`
- `src/components/` (reuse these; don't copy markup):
  - `Chip` (status chip), `Tile` (hero destination tile, a real link), `Card`, `SectionHeading`,
    `VerifiedBadge`, `StampLogo`, `ToggleButton` (aria-pressed, saved locally)
  - `DetailCards`: the six-card layout (Visa, Arrival card, Passport validity, Proof, Customs, Transit),
    used on the home page and every country page
  - `ValidityChecker`, `ArrivalCardsTable`, `UpdatesList`
- `src/layouts/Base.astro`: head/SEO/Open Graph, header, footer disclaimer
- `src/pages/`: `index`, `[passport]/[destination]` (generated pairs), `arrival-cards`, `trip-planner`,
  `about`, `404`, `sitemap.xml.ts`, `robots.txt.ts`
- `src/scripts/`: browser code (`home.ts`, `planner.ts`, `toggles.ts`, `passport-store.ts`);
  localStorage keys `entryready:passport`, `entryready:trip`, `entryready:destination`,
  `entryready:extra`, `entryready:toggles`
- `src/data/planner-data.ts`: slimmed data sent to the browser for the planner/trip preview
- `data/updates.json`: `ruleChanges` (date, destinationId, text, sourceUrl) and `borderReports`
  (date, destinationId, place, text). Only real entries: never invent examples.
- `scripts/check-data.ts`, `scripts/make-json-schema.ts`: Node scripts run with tsx
- `public/`: favicon, `og.png` (social image), `_headers` (Cloudflare security headers)
- `wrangler.jsonc`: Cloudflare Worker settings (static assets from `dist/`, 404 page, trailing slashes)

## Planned (not built yet): keep the structure ready
- More countries/passports: add JSON files + government domain suffix; pages/sitemap update automatically.
- Daily GitHub Action: fetch each source URL, diff, summarise with the Claude API, open a PR. Any data
  it proposes must keep `verified: false`. `check-data` already exits non-zero on invalid data.
- Email reminders (Resend free plan): reuse `buildChecklist()` from `src/lib/checklist.ts`.
- PWA with offline support (manifest + service worker in `public/`).
- Languages (en, zh-Hant, zh-Hans, ko): likely Astro i18n routing with UI strings in a dictionary;
  rule text would need per-language fields.
- Affiliate sections (eSIM, insurance): must be clearly labelled as ads/affiliate links and kept
  visually separate from official information.
