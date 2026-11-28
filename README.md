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
1. Run `npm run check-data`. It lists every unverified rule with its official source link.
2. Open the source, compare it with the JSON file (e.g. `data/destinations/japan.json`).
3. Fix anything wrong. When a rule is correct, set `"verified": true` and `"lastVerified": "YYYY-MM-DD"` (today).
4. For the country information (arrival card, validity, customs…), set the top-level `"lastVerified"`.
5. Run `npm run build`. If you made a typo, it stops and tells you the file and field.

Tip: open the folder in VS Code. The `$schema` line at the top of each JSON file makes it
underline mistakes and suggest field names while you type.

## Change settings
`src/config.ts`: site name, public address, "report a wrong rule" email.

## Add a country
Copy `data/destinations/japan.json` to e.g. `vietnam.json`, change every field (`id` must be `vietnam`),
keep `"verified": false`, and add the government domain ending (e.g. `.gov.vn`) to
`OFFICIAL_DOMAIN_SUFFIXES` in `src/data/schema.ts`. The pages, sitemap and planner update automatically.

More detail for developers (and Claude) is in `CLAUDE.md`.
