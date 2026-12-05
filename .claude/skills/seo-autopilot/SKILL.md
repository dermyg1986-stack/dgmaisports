---
name: seo-autopilot
description: Runs and explains the coded SEO autopilot for drillpitch.com (Ahrefs + Claude engine in seo/autopilot). Use when the user says /seo-autopilot, asks for an SEO run or status, or wants to change autopilot settings.
---

# /seo-autopilot

Read `seo/autopilot-config.md` first.

- **Run now:** `node seo/autopilot/run.mjs` (needs `AHREFS_API_KEY`; `ANTHROPIC_API_KEY` for drafts and briefs).
  Use `--dry-run` to write nothing, and `--no-ai` to skip Claude.
  If the keys aren't in this environment, tell the user to trigger the GitHub workflow "SEO autopilot (weekly)" instead.
- **Status:** summarise the newest `seo/reports/*.md` and compare it with the previous one.
- **Settings:** edit `seo/autopilot/config.json` (competitors, seed keywords, limits, keyword filters).
- **After a run:** offer to (1) polish the top drafts, (2) turn a brief into a full article,
  (3) prospect manually with `/backlinks prospect <tactic>` when Ahrefs is on the free plan.

Never send email, publish, deploy or buy links. Drafts are for the owner to review.
