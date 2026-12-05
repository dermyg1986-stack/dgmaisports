# DrillPitch SEO autopilot (free)

No subscriptions, no paid APIs. Runs on the Netlify project **drillpitch-seo-autopilot** and stores everything in the
existing Supabase project.

## What it does every day (06:37 UTC)

1. Reads https://www.drillpitch.com/sitemap.xml.
2. **IndexNow**: sends every new page, and every page whose `<lastmod>` changed, to Bing, Yandex, Seznam and Naver
   (Bing also powers ChatGPT search and Copilot). Uses the key file already on the site:
   `/d8f4a2b1c3e5f6a7b9c0d1e2f3a4b5c6.txt`.
   → **Whenever you change a page, update its `<lastmod>` in sitemap.xml and the autopilot pings it the next morning.**
3. **On-page audit** of 60 pages per day (oldest first, the whole site roughly every 9 days): 404s, noindex pages in the
   sitemap, redirects, titles cut off with "...", duplicate `<title>`, missing or cut-off descriptions, H1s,
   canonicals and structured data.
4. Writes a report to Supabase (`seo_reports`), with your own visit and sales numbers alongside it.

## Reading the report

Supabase → SQL editor:

```sql
select markdown from seo_reports order by run_date desc limit 1;
```

Or, in Claude Code, type `/seo-autopilot`.

## Run it now

Netlify → drillpitch-seo-autopilot → Logs & metrics → Functions → **seo-daily** → Run now.

## Settings

`seo/autopilot/config.mjs` (pages per run, limits). Environment variables on the Netlify project (already set):

| Variable | What |
|---|---|
| `SUPABASE_URL` | Supabase project URL |
| `SUPABASE_ANON_KEY` | public publishable key (safe to expose) |
| `SEO_AUTOPILOT_SECRET` | shared secret; Supabase stores only its SHA-256 and refuses calls without it |

## Local

```bash
cd seo && node autopilot/run.mjs --dry-run      # audit the live site, print report, save nothing, no IndexNow
```

## Search Console data

Google Search Console exports (Performance → Export) can be given to Claude via `/seo-autopilot`, which turns them into
title/description rewrites for pages that rank on page 1 but get few clicks.
