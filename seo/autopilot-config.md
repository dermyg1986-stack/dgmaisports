# SEO Autopilot: how it runs

**Engine:** `seo/autopilot/run.mjs` (Node 22, Ahrefs API v3 + Claude API). Settings live in `seo/autopilot/config.json`.
**Schedule:** GitHub Actions `.github/workflows/seo-autopilot.yml`, Mondays 06:37 UTC (and on demand via "Run workflow").
**Autonomy:** prepare and report only. It never sends email, publishes or deploys.

## Each run
1. Ahrefs: Domain Rating for you and your competitors (free plan), plus with **Lite or above**: backlink stats, referring domains,
   rankings, competitor link gap, broken links on competitor sites, and "winnable" keywords (KD ≤ 25 where a DR ≤ 30 site already ranks top 10).
2. New link prospects are scored and appended to `seo/backlinks/tracker.csv` (deduped).
3. Claude drafts outreach emails → `seo/backlinks/drafts/<date>/`, and writes content briefs → `seo/content-briefs/`.
4. The live-link checker updates the tracker.
5. Snapshot → `seo/data/snapshots/<date>.json`; report → `seo/reports/<date>.md`, with week-on-week changes.

## One-time setup (owner)
- [ ] GitHub repo → Settings → Secrets → Actions: add `AHREFS_API_KEY` and `ANTHROPIC_API_KEY`
- [ ] Merge this branch into the default branch (GitHub only runs scheduled workflows from the default branch)
- [ ] Add 3–5 competitor domains to `config.json` → `competitors`
- [ ] Fill in `FILL IN` / `ASSUMED` in `seo/backlinks/site-profile.md`
- [ ] Optional: upgrade Ahrefs to Lite+ to unlock everything in step 1

Baseline (5 Dec 2026): Ahrefs DR 6. Plan: Free.
