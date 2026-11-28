# EntryReady Asia

Entry requirements for travel in Asia, with the official source and a "last verified" date next to every rule.
Static site: Astro + TypeScript + plain CSS, data in JSON, hosted free on Cloudflare Workers.

**Live site:** https://entryready-asia.oliviamythmsn.workers.dev. Every push to `main` on GitHub redeploys it automatically.

## Run it on your computer
1. Install **Node.js 22 or newer** from https://nodejs.org (choose the "LTS" version).
2. Open a terminal in this folder and run `npm install` (first time only).
3. Run `npm run dev` and open **http://localhost:4321** in your browser.
4. Edit files; the page refreshes by itself. Stop the server with `npx astro dev stop`.

## Verifying the data (before launch)
Each country file (e.g. `data/destinations/japan.json`) stores its visa rules as **lists**, the way
governments publish them: `special` (own citizens, one-off schemes), `groups` (e.g. "visa-free for 90
days: …"), and a `default` for everyone else. Passports we are unsure about are in `needsCheck`.

1. Run `npm run check-data -- --short` for the overview, or `npm run check-data` for every detail.
2. For each list: open its `sourceUrl`, compare the passports and days. Fix anything wrong.
   When a list is correct, set `"verified": true` and `"lastVerified": "YYYY-MM-DD"` (today) on it.
3. For each `needsCheck` passport: find which list it belongs on, add it there, and remove it from `needsCheck`.
4. Confirm each source link marked `"toConfirm": true`, then delete that line.
5. For the country information (arrival card, validity, customs…), set the top-level `"lastVerified"`.
6. For each arrival card, copy the exact wording from the official site into `"officialWording"` and check the `"window"`: days or hours exactly as the site says, whether the arrival day counts (`includesArrivalDay`), and for countries with several time zones which zone the system counts in (`systemTimezone`). `npm run check-data` lists every open question.
7. For each eVisa / online permit / e-VoA rule, check its `"applyUrl"` is the real application page, or add one where `npm run check-data` says it is missing (government sites only).
Start with `verification/2026-11-28-official-sources.md`: it lists each official page Claude read, the exact quotes and what changed.

8. Run `npm test` and `npm run build`. A typo, or a passport in two lists, stops the build with a clear message.

## Other visas or residence
Some rules depend on documents a traveller already has (e.g. Indians with a US visa entering the
Philippines). These are `visaPolicy.concessions` in the country files: each lists the
`acceptedDocuments` (issuing country, document types, minimum validity in days) and the result.
Each country also has a `returningResident` rule for people who live there. All drafts are
`"verified": false`; check them like the other rules (`npm run check-data` lists them).
Travellers' documents are stored only in their own browser.

## Rule changes and traveller reports
Both are plain data files; no code changes needed.
- **`data/changes.json`**: add an entry `{ "id", "date", "country", "title", "detail", "sourceUrl", "verified": false }`.
  `country` is the file name of a destination (e.g. `"japan"`). It appears on /rule-changes/, the RSS feed,
  the home page and that country's pages. Set `"verified": true` only after checking the source.
- **`data/reports.json`**: reports arrive by email from the /report/ form. Add one as
  `{ "id", "date", "country", "place", "text", "approved": false }`, edit out personal details, and set
  `"approved": true` when it's ready to show. Unapproved reports never appear on the site.
- The entries there now are **SAMPLES**: replace or delete them (`npm run check-data` lists them).

## Source monitor (daily, on GitHub)
Every day GitHub runs `.github/workflows/monitor.yml`, which checks every official source page in `/data`:
- **Meaningful change** → a pull request titled "Source changed: …" with a plain-English summary
  (written by Claude), the link, the changed text, and a suggested data edit. Every edited rule is
  `"verified": false`. Check the page yourself, fix the edit if needed, then merge.
- **Page couldn't be read** (blocked, PDF, needs JavaScript) → a weekly issue "Check manually: …".
- **Nothing changed / harmless change** → nothing to do (snapshots are saved in `monitor/snapshots/`).

Run it now: GitHub → **Actions** → **Monitor official sources** → **Run workflow**.
On your computer (report only, needs internet): `npm run monitor` or `npm run monitor -- --only mofa.go.jp --no-ai`.
Offline tests: `npm run test:monitor`. Claude costs: only pages whose rule text changed are sent, roughly 5–10 US cents each (most days: none).

## Change settings
`src/config.ts`: site name, public address, "report a wrong rule" email.

## Add a country
Copy an existing file in `data/destinations/`, change every field (the `id` must match the file name),
keep every `"verified": false`, and add the government domain ending to `OFFICIAL_DOMAIN_SUFFIXES` in
`src/data/schema.ts`. Pages for every passport, the overview page and the sitemap update automatically.

More detail for developers (and Claude) is in `CLAUDE.md`.
