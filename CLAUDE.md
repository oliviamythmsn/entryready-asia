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
3. The site must never present unverified data as verified. Country pages show ONE trust banner at the
   top (`src/components/TrustBanner.astro`): "Checked against <domain> on <date>" only when the rule, the
   country info and the arrival card are all verified; otherwise a prominent "Not yet checked against the
   official source" notice. Lists elsewhere (rule changes, checklist) use `VerifiedBadge.astro`.
   Do not weaken, hide or restyle these notices to be less visible.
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
  Every <select> uses the same chevron as the passport combobox (appearance: none) and date boxes are left-aligned,
  so all fields look alike on iPhone, Android and desktop.
  Must look right at 360px, 720px and 1280px; no horizontal page scroll (tables scroll inside `.table-wrap`).
- Honesty in the UI: never claim features or checks that don't exist (no "checked daily", fake updates,
  live alerts or app downloads). Unbuilt features are hidden (language menu, app) or say "Coming soon".
  Border reports are hidden until at least one approved report exists. Hero text lives in `src/config.ts`.
- Wording: plain verdicts, not jargon ("No visa needed — stay up to 90 days", "Apply online before you go",
  "Get a visa from the embassy before you go": `verdict()` in `src/lib/status.ts`; chip labels in STATUS_INFO;
  "What's this?" texts in `whatsThis()`). Short sentences, bold dates and numbers, one idea per line.
  Say "free" once per button, except on /arrival-cards/, where the "Before you file" notice says it once for the page. Missing official wording is listed by check-data, never shown in the UI.
- Config flags in `src/config.ts`: `MAX_TRIP_STOPS` (the stop limit, used everywhere it is mentioned),
  `SHOW_LANGUAGE_MENU` / `SHOW_APP_LINK` (header extras, off until they exist), `HIDE_FROM_SEARCH_ENGINES`
  (true while building: robots.txt "Disallow: /" + noindex meta on every page; set false at launch). The live site is
  also behind Cloudflare Access (owner's login) until launch.
- "Not yet verified" is explained once per page, where it first appears (`src/scripts/verify-explainer.ts`, links
  to /about/#verify). Privacy wording everywhere: "Saved only in this browser on your device. Never sent to us."
- Contact email: `REPORT_EMAIL` in `src/config.ts` (the one place). A production build always fails if it contains
  "example.com". Empty/placeholder = contact links hidden;
  with `REQUIRE_CONTACT_EMAIL_IN_PRODUCTION = true` (currently false, owner's choice) a production build (Cloudflare
  `WORKERS_CI=1`, or `npm run build:prod`) FAILS until it is a real address.

## Commands
- `npm install`: install tools (first time only)
- `npm run dev`: local site at http://localhost:4321 (stop with `npx astro dev stop`)
- `npm run build`: build into `dist/` (fails on any data problem)
- `npm run build:prod`: same, in production mode (also fails while the contact email is a placeholder)
- `npm run check-data`: verification to-do list; `-- --ping` also tests that each link loads
- `npm run schema`: regenerate `data/*.schema.json` (editor autocomplete) after changing `schema.ts`
- `npx astro check`: TypeScript check
- `npm test`: every passport resolves to exactly one rule at every destination (summary table), then the
  document tests (`scripts/test-documents.ts`), then the arrival-card window tests (`scripts/test-arrival-window.ts`)
- `npm run check-data -- --short`: per-destination report without the long needsCheck lists
- `npm run deploy`: THE ONLY manual deploy command. Stops unless this copy matches GitHub's main (`scripts/check-deploy.mjs`),
  then deletes `dist/`, builds and runs `wrangler deploy` (needs Cloudflare login). Pushing to main also deploys.
- `npm run monitor` (report only) / `-- --save` / `-- --only <text>` / `-- --no-ai`; `npm run test:monitor`

## Data model
- `data/passports.json`: 203 entries: every UN member (ISO 3166-1 alpha-2 ids), observers (va, ps), and
  separate documents (hk, mo, gb-bno, tw, xk). Fields: `id, name, slug, commonAliases, region, groups, kind`.
  - `slug` is used in links WITHOUT "-passport": `/united-kingdom-passport/japan/`.
  - `groups`: tags reused in policy lists: `eu, schengen, eea, asean, gcc, commonwealth` (see `GROUP_TAGS`).
    A wrong tag changes the answer at every destination that uses it.
  - `kind: "special_document"` (refugee-td, stateless-td, un-lp) always resolves to "check with embassy".
- `data/destinations/<id>.json`: one file per country (file name = `id` = URL `/japan/`). Country fields:
  `arrivalCard, passportValidityMonths, onwardTicket, proofOfFunds, accommodationProof, customs, transit,
  sources[{title, url, toConfirm?}], lastVerified`, plus:
  - `entryPoints[{id, name, iata, city, timezone}]` + `defaultEntryPoint` (most popular, e.g. Bali "dps" for
    Indonesia). Countries with several time zones list each airport. Country lists show the country NAME only
    (no capital city). Only multi-zone countries ask "Where in <country> are you landing?" (planner + country page):
    airports grouped by time zone (`airportGroups()`: "Central Indonesia time (WITA, UTC+8)"), a one-line reason
    (`zonesExplainer()`), plus "Somewhere else / not sure yet" (`UNSURE_ENTRY` = "unsure": uses the zone with the
    smallest UTC offset = the latest, safe opening, and adds "Exact time depends on your airport"). Browser filler:
    `src/scripts/airport-select.ts`. Landing-time hint names the clock ("Bali time, where you land.").
  - `arrivalCard {required, name, officialUrl, window, officialWording (exact official text; "" = not copied yet),
    notes, verified, lastVerified}`. `window` is null (no fixed window) or ONE of — never convert days ↔ hours:
    - `{type: "calendar_days", days, includesArrivalDay: true|false|null, anchor, systemTimezone}`: opens 00:00 on
      arrival date − (days − 1) if true, − days if false; null = not confirmed → the later date + "Opening date to be
      confirmed". systemTimezone = IANA zone, "entry_point", or null (not confirmed → latest opening across the
      country's zones + "Exact opening time to be confirmed").
    - `{type: "exact_hours", hours, anchor}`: the instant − hours, shown in the arrival airport's time.
    anchor "departure" counts from the departure city's date/time. Times always name the zone in plain words
    ("Bali time (WITA, UTC+8)"), plus the departure city's time when its clock differs. `check-data` lists cards with
    includesArrivalDay null and multi-zone cards with systemTimezone null.
  - `arrivalCard.officialApp` (optional) `{name, note?, sourceUrl (government page that NAMES the app), appStoreUrl
    (apps.apple.com), googlePlayUrl (play.google.com), verified, lastVerified}`: "Or use the official app" box with its own
    badge (`OfficialApp.astro`). Add only when a government page names/links the app (evidence:
    `verification/2026-11-29-official-apps.md`); never apps found only in a store or blog. `check-data` lists them.
    `PhoneQr.astro`: QR of the official card URL, made at build time, folded behind "Open it on your phone (QR code)",
    laptops only (hidden on phones).
  - `arrivalCard.reason`: plain Required/Optional reason ("Optional — you can use paper forms instead; it speeds up
    arrival"), shown once. No window → "Fill it in any time before you fly".
  - NOTES NEED A SOURCE: `notes` on rules, special rules for other visas and the arrival card are shown ONLY when
    `notesSourceUrl` is set; otherwise they are hidden and `check-data` lists them ("NOTES HIDDEN ON THE SITE").
  - `comingChanges[{date, text, sourceUrl}]` (destination, optional): announced future changes, shown as a dated
    "Coming change" line with its source on country pages.
  - `visaPolicy.special[]`: one-off arrangements (own citizens, HK/Macao/China/Taiwan permits, trial schemes)
  - `visaPolicy.groups[]`: the published lists `{id, label, passports: [ids or tags], status, maxStayDays,
    actionText, notes, sourceUrl, applyUrl?, verified, lastVerified, expiresOn?}`
  - `conditions` (any rule, optional): short conditions from the rule's own sourceUrl ("ePassport required"; BN(O):
    "Only if you have the right of residence in Hong Kong…"). Shown in a "Conditions" box under the verdict.
  - `visaPolicy.residenceRoutes` (optional; Japan's eVISA): when the passport's result is `visa_required`, the answer card
    asks "Where do you live?" (default: passport country, saved in `entryready:residence`) and the route
    `{id, residence[], nationals?, status evisa|visa_required, verdict, actionText, conditions?, usesEvisa}` (else `fallback`)
    sets the verdict, chip and steps; `evisaConditions` + `warning` shown with eVisa routes. Logic: `src/lib/residence.ts`;
    box: `ResidenceRoute.astro`; browser: `country.ts`. The trip checklist still uses the passport rule only.
  - `customs[]`: plain strings (covered by the country `lastVerified`) or `{text, sourceUrl, verified, lastVerified}`
    (shown with "Source: <domain>" and its own badge).
  - `applyUrl` (any rule, optional): the official page where you APPLY (eVisa, online permit, e-VoA). Must be a
    government domain (build fails otherwise). Drives the "Apply on <domain>" button and the checklist's apply
    task; no applyUrl = no button. `check-data` lists eVisa/permit/VoA rules still missing one.
  - `visaPolicy.default`: everyone else
  - `visaPolicy.concessions[]` (special rules for holders of another country's visa or residence card; the UI never
    says "concession"): `{id, appliesTo: [ids or tags], needsCheck: [ids], acceptedDocuments: [{issuer: country id |
    "schengen", types: [visa | residence | permanent_residence], minValidityDays?, notes?}], effect: {status,
    maxStayDays, actionText}, conditions: [short plain sentences], notes, sourceUrl, applyUrl?, verified,
    lastVerified, expiresOn?}`. Applied only when the traveller adds a matching document valid on arrival
    (+ minValidityDays). A document from any Schengen country satisfies "schengen". Passports in the rule's own
    `needsCheck` are NEVER applied (appliesTo may be empty for a draft). Never put a passport in appliesTo unless sure.
  - `countryCode` (the destination's own passport id) and `returningResident {types, actionText, reEntryPermit,
    arrivalCard, notes, sourceUrl, verified, lastVerified}`: shown instead of tourist rules when the traveller
    enters a residence permit issued by the destination itself.
  - `needsCheck[]`: passports we are NOT sure about. They are left out of every list (so they get the
    default) and the site shows "Not yet confirmed for your passport".
- LOOKUP ORDER (`src/lib/policy.ts`, used everywhere): special document → special → groups → default.
  A passport may be in at most ONE group per destination (the build fails on duplicates).
  Rules past `expiresOn` are skipped; the UI shows "This rule ends on <date>" before that.
- NEVER guess a passport into a visa-free list. If unsure, leave it out and add it to `needsCheck`.
- `status` ∈ `visa_free | evisa | visa_on_arrival | online_permit | visa_required | citizen | check_with_embassy`
- Field rules: `src/data/schema.ts` (strict objects: unknown/misspelled keys fail the build). Cross-file
  checks (unknown ids/tags, duplicates, needsCheck conflicts): `src/data/load.ts`.

## Code map
- `src/config.ts`: site name, public URL, report email (one place)
- `src/data/schema.ts`: Zod rules + TS types + official-domain list
- `src/data/load.ts`: reads and validates all JSON; cross-file checks; `pairPath()` builds URLs
- `src/lib/`: pure logic, no DOM (runs at build time AND in the browser)
  - `policy.ts` (the lookup), `search.ts`, `dates.ts`, `status.ts`, `validity.ts`
  - `documents.ts`: "Other visas and residence": `getResult(passport, dest, documents, arrivalDate, ctx)` →
    `{baseResult, finalResult (null = returning resident), changedBy {document, label, kind, conditions},
    notApplied [{code: wrong_issuer | wrong_type | expired | too_short | not_needed, reason}], potential}`
    (`evaluateDocuments()` = same, object argument). Also `calloutText()` ("You may not need a visa", only for
    visa_required/evisa/visa_on_arrival/online_permit), `specialRuleIssuers()` (benefit line: N destinations, top
    issuers), `relevantIssuers()` (issuer tiles), `documentChanges()` (before → after), `describeDocument()` ("US visa").
  - `checklist.ts`: trip → dated tasks (apply 14/28 days before, e-VoA 3 days, arrival-card window,
    passport validity, onward ticket, over-stay). Each task has a stable id (calendar UID, reminders).
  - `arrival-window.ts`: time-zone maths with built-in Intl (no library): `computeWindow(window, placeFor(dest,
    entryPointId), times)` (opening moment, last chance = 24 h before departure; a missing time is tried at 00:00 and
    23:59 and the later opening is used, marked approximate only if they differ), `formatOpening()`
    ("1:00am Tue 8 Dec, Bali time (WITA, UTC+8)"), `windowLabel()` ("Opens 3 days before you land").
    Departure zone = previous stop's airport, or the browser's. Country pages show the opening date for the page's
    arrival date (airport choice saved in localStorage `entryready:airports`).
  - `ics.ts` (calendar file; arrival cards = timed UTC events at the opening + "last chance", left out once "Done"),
    `reminders.ts` (data structure for future email reminders, `sendAt` for timed ones; nothing is sent)
- `src/components/` (reuse these; don't copy markup):
  - `WarningIcon` (THE warning icon: inline SVG yellow triangle, aria-label="Warning"; markup in
    `src/lib/warning-icon.ts`, also used by browser scripts). Never use a plain "!" or "⚠" for a warning.
  - `ExternalLink` (EVERY link leaving the site: new tab, rel="noopener noreferrer", domain in the text,
    e.g. text="Open {domain} (free)"; browser version `externalLinkNode()` in `src/lib/links.ts`). Links must be
    full https URLs straight to the page (no redirects/shorteners/tracking); `check-data` lists every one and
    `-- --ping` reports redirects. Don't link to things that don't exist yet (app stores): plain "coming soon" text.
  - `Chip` (status chip), `Tile` (hero destination tile, a real link), `Card`, `SectionHeading`,
    `VerifiedBadge`, `StampLogo`, `ToggleButton` (aria-pressed, saved locally)
  - `TrustBanner` (one per country page), `VisaCard` (inside the country page timeline)
  - `VisaCard` ("Apply on <domain>" button, shown only when the rule has an `applyUrl`;
    data-f fields refilled in the browser by `src/scripts/rule-view.ts`; keep in step)
  - `PassportPicker`: two groups, "Countries and territories" (A–Z) and "Other travel documents" (refugee,
    stateless, UN laissez-passer, BN(O)), with one-line notes (`src/lib/passport-notes.ts`; Hong Kong/Macao SAR helper). Plain A–Z <select> without
    JavaScript, upgraded by `src/scripts/combobox.ts` to an ARIA combobox (filter by name + aliases, Enter = top
    match, arrows, Escape, chevron opens the full list, 44px rows)
  - Other visas and residence: `DocsLauncher` (line under the passport picker: benefit + "Your other visas and
    residence (N)"), `DocsDialog` (guided steps: issuer → type → expiry → what changes; list/edit/remove; native
    <dialog>, bottom sheet on phones), `DocIcons` (flat inline SVGs), `OtherVisasExplainer` (only on
    /other-visas-and-residence/; worked example built with getResult at build time). All run by
    `src/scripts/docs-controller.ts` (buttons: data-docs-check / -manage / -yes / -no / -change, data-whatif-toggle).
    Country pages: `src/scripts/pair.ts` fetches `/entry-data.json` (src/pages/entry-data.json.ts) only when needed.
  - `DestinationOverview`, `PassportOverview`, `ListSearch`, `ValidityChecker`
  - `ChangeList`, `ReportList`, `CountryUpdates` (latest change + reports on country pages)
- `src/layouts/Base.astro`: head/SEO/Open Graph, header + nav ("Check entry rules", "Arrival cards", "My trip",
  "Rule changes"), footer. Phones: sticky top `context-bar` on country pages (passport → country, "Change") and a
  sticky bottom "My trip (N stops) →" bar once the trip has a stop (`src/scripts/trip-bar.ts`).
- THE JOURNEY (structure of the site):
  - Home (`index.astro` + `scripts/home.ts`): ONE white search card on the green band: "Your passport", "Going to",
    "Arriving (optional)" (labels above, matching 50px boxes; stacked on phones, one row from 900px) + "Show what I need" → `/<passport>-passport/<country>/?arrive=YYYY-MM-DD` (passport, country
    and date saved; date key `entryready:arrive`), three entry cards, compact 10-country grid for the passport,
    trust strip, 3 latest rule changes. No detail panels, tables or explainer on the home page.
  - Country result page (`[slug]/[destination].astro` + `scripts/country.ts` + `scripts/pair.ts`): breadcrumbs,
    "Your details" (`YourDetails.astro`): three labelled parts PASSPORT | GOING TO | ARRIVING ("Add a date" link when
    empty) + a quiet pencil "Edit" link; 2 x 2 grid on phones under 480px (`YourDetails.astro`: fix passport/country/date
    in place; date only = no reload, ?arrive= kept in the URL; the phone context bar's Change opens it), trust banner, ANSWER CARD (verdict, up to 3 dated "Your things to do" from `answerSteps()`, ONE primary link
    from `primaryLink()`, inline "When do you arrive?", "Add to my trip"), then a TIMELINE: Before you book (visa card,
    "What's this?", passport check) → N weeks before (only if an application is needed) → arrival card stage
    (real opening date, airport choice) → At the airport → At the border (customs grouped by `src/lib/customs.ts`),
    then "More details" <details> (transit, official wording, sources, how we verify).
    `src/lib/journey.ts` holds the shared logic (runs at build time and in the browser).
  - My trip (`/my-trip/`, old `/trip-planner/` redirects): a 3-step flow with a progress indicator
    (1 Where are you going: stops, first row in the HTML via `StopRow.astro` and prefilled from the last country page
    viewed (`entryready:destination`) and `entryready:arrive`; 2 Your passport: passport, expiry, "Do you have a visa
    or residence card from another country?"; 3 Your checklist: ONE date-ordered timeline, Done, "Add to calendar
    (.ics)", "Copy checklist", "Share link" = the trip in the URL hash `#trip=` (stops + passport only; asks before
    replacing a saved trip). `addStopToTrip()` in `scripts/trip-store.ts`.
  - Country overview (`/thailand/`, `DestinationOverview.astro` + `scripts/dest-overview.ts`): "Find your passport"
    combobox → that passport's page, summary bar of counts per result, latest change as a dated alert with "Read more",
    passports grouped by RESULT with stay + basis ("tourism scheme", "bilateral agreement"); groups over 12 show 12 +
    "Show all (N)" (<details>).
  - Arrival cards (`/arrival-cards/` + `scripts/arrival-cards.ts`): "Before you file" notice (free / scams, government
    links only, privacy, independent guide), controls: "Arriving on [date]", "Find a country" (filters by country or form
    name), "Only my trip" (shown when My trip has stops; uses each stop's own date and airport), then a calm LIST (no boxes)
    grouped "You need to file" / "Optional" / "Not needed" (heading text + colour dot). One row per country: name + form
    name | "Opens <date>" (the main line) | official button, then quiet extras: official app as one text line,
    "Open it on your phone (QR code)" fold-out (laptops only), "Official wording and notes" fold-out.
- `src/pages/`: `index`, `[slug]/index` (both `/japan/` and `/<passport>-passport/` overviews),
  `[slug]/[destination]` (~2,000 generated pairs), `passports`, `arrival-cards`, `my-trip`, `about`,
  `rule-changes/index`, `rule-changes/rss.xml.ts`, `report`, `other-visas-and-residence`, `entry-data.json.ts`,
  `404`, `sitemap.xml.ts`, `robots.txt.ts`. The build takes a few seconds; keep pages generated from the lookup.
- `src/scripts/`: browser code (`home.ts`, `planner.ts`, `toggles.ts`, `passport-store.ts`,
  `trip-store.ts` (saved trip, version 2 format: stops with optional `arrivalTime`, `departureDate`,
  `departureTime`, `entryPointId`; `doneTasks` = arrival-card task ids ticked "Done"), `trip-render.ts` (stop cards + date-ordered list,
  shared by the planner and the home preview));
  localStorage keys `entryready:passport`, `entryready:trip`, `entryready:destination`,
  `entryready:documents` (visas/residence: browser only, never sent anywhere; stated on /about/#privacy),
  `entryready:docs-answers` ("No" answers per destination), `entryready:airports` (country-page airport choice),
  `entryready:arrive` (arrival date from the home form / country page / arrival cards page),
  `entryready:residence` ("Where do you live?" on Japan visa results),
  `entryready:toggles`. Home accepts `?passport=<id>&documents=open` (opens the guided steps). No browser alert()/confirm(): use in-page confirms.
- `src/data/planner-data.ts`: compact passports + policies sent to the browser (home, planner)
- `data/changes.json`: `changes[{id, date, country, title, detail, sourceUrl, verified}]` → `/rule-changes/`
  (filter `?country=`), RSS `/rule-changes/rss.xml`, 3 latest on home, latest per country on country pages.
  `verified` follows the verified-data rule (only the owner sets true).
- `data/reports.json`: `reports[{id, date, country, place, text, approved}]`. ONLY `approved: true` reports are
  loaded (filtered in `load.ts`); always labelled "Traveller report". Submitted via `/report/` (mailto form).
- Never invent real-looking changes or reports. The current entries are marked SAMPLE in their text;
  `check-data` flags any entry containing "SAMPLE".
- Following countries: `follow:<country>` toggles in localStorage, highlighted by `src/scripts/changes.ts`.
  TODO for email alerts is in `src/scripts/toggles.ts`.
- `scripts/check-data.ts`, `scripts/make-json-schema.ts`: Node scripts run with tsx
- SOURCE MONITOR (built): `scripts/monitor.ts` + `scripts/monitor/` (`sources.ts` collects URLs and
  which entries cite them; `fetch-page.ts`; `extract.ts` readable text, metadata-line filter, changed-line
  excerpt, relevance; `snapshots.ts` per-URL files in `monitor/snapshots/`; `ai.ts` Claude call
  (`claude-opus-5-5`, structured output, `fallbacks: "default"`, key from `ANTHROPIC_API_KEY` only);
  `edits.ts` applies suggested edits to allow-listed fields, FORCES `verified: false` / `lastVerified: null`,
  runs check-data + test-policies and rolls back on failure; `github.ts` PRs per change (branch
  `monitor/<slug>`, skipped while one is open) and the weekly `check-manually` issue).
  Workflow `.github/workflows/monitor.yml` (daily + "Run workflow"). Offline tests: `npm run test:monitor`.
  Claude is called only for relevant text changes, max `MONITOR_MAX_AI` per run.
- `public/`: favicon, `og.png` (social image), `_headers` (security headers), `_redirects` (old URLs)
- `wrangler.jsonc`: Cloudflare Worker settings (static assets from `dist/`, 404 page, trailing slashes)

## Planned (not built yet): keep the structure ready
- More countries: add a destination JSON + government domain suffix; pages/sitemap update automatically.
- Email reminders (Resend free plan): saved trips already store `remind` per stop and `reminders`
  settings; a job calls `buildChecklist()` then `reminderJobs()` (`src/lib/reminders.ts`).
- PWA with offline support (manifest + service worker in `public/`).
- Languages (en, zh-Hant, zh-Hans, ko): likely Astro i18n routing with UI strings in a dictionary;
  rule text would need per-language fields.
- Affiliate sections (eSIM, insurance): must be clearly labelled as ads/affiliate links and kept
  visually separate from official information.
