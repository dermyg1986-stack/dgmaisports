# SEO Autopilot: how it runs

| Piece | Where |
|---|---|
| Engine | `seo/autopilot/` (Ahrefs API v3 + Claude API) |
| Settings | `seo/autopilot/config.mjs` (competitors, seed keywords, limits) |
| Schedule | Netlify project **drillpitch-seo-autopilot** → `seo-weekly`, Mondays 06:37 UTC |
| Worker | Netlify background function `seo-run` (15-minute limit) |
| Data | Supabase project **Drill Pitch** → `seo_prospects`, `seo_drafts`, `seo_briefs`, `seo_reports`, `seo_snapshots`, `seo_context` |

drillpitch.com itself is **not** touched; the autopilot is a separate Netlify project with no public pages.

## Each Monday
1. Pulls last week's visits, search visits, purchases, revenue and subscriptions from Supabase (`seo_business_metrics()`, aggregates only).
2. Ahrefs: Domain Rating for you and your competitors (free plan). With **Lite or above** it also pulls backlinks, rankings,
   competitor link gap, broken links and "winnable" keywords.
3. Scores new link prospects and adds them to `seo_prospects`.
4. Claude drafts outreach emails (`seo_drafts`) and content briefs (`seo_briefs`).
5. Re-checks links you've won (status `won`/`live`).
6. Saves the weekly report to `seo_reports` (read it in Supabase → Table editor → seo_reports → markdown).

It never sends email, publishes or deploys.

## Your workflow in Supabase (Table editor)
- `seo_drafts`: copy, tweak and send. Then in `seo_prospects` set `status = pitched` and `pitch_sent` = today.
- When a site says yes: set `status = won` and `live_link_url`. The autopilot confirms it's live next Monday.
- `seo_briefs`: write or publish the page, then set `published = true`.
- `seo_context`: edit the site profile, playbook or email templates the AI uses.

## Netlify environment variables (project: drillpitch-seo-autopilot)
| Variable | Value |
|---|---|
| `SUPABASE_URL` | https://scygmtufeeyyuecyppdw.supabase.co (set) |
| `SEO_RUN_SECRET` | random secret (set) |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase → Project Settings → API keys → service_role **(you add, mark secret)** |
| `AHREFS_API_KEY` | Ahrefs → Account → API keys **(you add, mark secret)** |
| `ANTHROPIC_API_KEY` | console.anthropic.com → API keys **(you add, mark secret)** |

After adding variables, redeploy. To run immediately: Netlify → Functions → `seo-weekly` → **Run now**.

## Local run (optional)
`cd seo && npm install && node autopilot/run.mjs --store=supabase` with the same variables set.
Use `--dry-run` to write nothing.

Baseline (5 Dec 2026): Ahrefs DR 6 (Free plan). Search engines sent 21 of 1,392 tracked visits (1.5%) from 18 Nov to 5 Dec.
