---
name: seo-autopilot
description: Runs and explains the free SEO autopilot for drillpitch.com (Netlify scheduled function + Supabase; IndexNow pings and a daily on-page audit). Use when the user says /seo-autopilot, asks for an SEO report or status, shares Search Console exports, or wants SEO fixes for drillpitch.com.
---

# SEO autopilot (free)

Code: `seo/autopilot/` (engine), `seo/netlify/functions/seo-daily.mjs` (daily 06:37 UTC). Docs: `seo/autopilot-config.md`.
Supabase project `scygmtufeeyyuecyppdw`; tables `seo_pages`, `seo_snapshots`, `seo_reports`.
No paid APIs: do not add Ahrefs, OpenSEO or Claude API calls to the scheduled job.

## When invoked

1. Read the latest report with Supabase `execute_sql`:
   `select run_date, markdown from seo_reports order by run_date desc limit 2;`
   If there is none, say the job has not run yet and how to run it (Netlify → Functions → seo-daily → Run now).
2. Summarise in plain English: what changed, the "Fix first" list, business numbers.
3. If the user provides Search Console exports (xlsx) or Windsor `searchconsole` data is available, find:
   - pages at position ≤ 12 with ≥ 40 impressions and CTR < 3% → propose a new `<title>` (≤ 60 chars, query first)
     and meta description (120–155 chars, a reason to click);
   - pages at positions 11–30 with the most impressions → propose content and internal-link improvements.
4. Site fixes are made on a copy of the site source and delivered as a zip of changed files
   (see `seo/site-fixes/`). Never deploy drillpitch.com without the user's explicit approval.
   After changing pages, bump their `<lastmod>` in sitemap.xml so the autopilot pings IndexNow.

Only white-hat techniques. Never invent statistics.
