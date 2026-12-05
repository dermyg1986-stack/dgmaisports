---
name: backlinks
description: White-hat backlink campaign manager for drillpitch.com. Prospects link opportunities, scores them, drafts personalised outreach, tracks status in seo/backlinks/tracker.csv, verifies live links and reports progress. Use when the user says /backlinks, asks to build links, find link prospects, write outreach, check backlinks, or report link-building progress.
---

# /backlinks: DrillPitch link-building workflow

Usage: `/backlinks <command> [options]`

| Command | What it does |
|---|---|
| `audit` | Baseline: DR, referring domains, competitors' link sources |
| `prospect <tactic> [n=30]` | Find and score n new prospects, then append them to the tracker |
| `pitch [n=20]` | Draft personalised emails for the top unpitched prospects |
| `follow-up` | Draft one follow-up for pitches sent 5–7+ days ago with no reply |
| `verify` | Run the live-link checker on won/live links |
| `report` | Weekly summary, win rate by tactic, next focus |
| `weekly` | prospect → pitch → follow-up → verify → report in one go |

With no command, run `report`, then suggest the next step.

## Ground rules (always)
1. Read `seo/backlinks/site-profile.md` and `seo/backlinks/playbook.md` first. If the
   profile still has `FILL IN` or `ASSUMED` items that matter for the task, tell the user which ones.
2. **White-hat only.** Never buy links, create link networks, post to comments or forums,
   submit to mass directories or set up reciprocal link schemes, even if asked. Explain that
   Google penalises these and suggest the closest legitimate tactic instead.
3. **Never send email or submit forms yourself.** Write drafts to
   `seo/backlinks/drafts/YYYY-MM-DD/<domain>.md`, or create Gmail drafts *only if* the
   user asks and the Gmail connector is available. The user reviews and sends.
4. Never invent contact emails, statistics or proof points. Use only what's in the site profile.
5. The tracker CSV is the single source of truth. Keep its header and column order, and quote fields with commas.

## Commands

### audit
- `mcp__Ahrefs__public-domain-rating-free` for drillpitch.com and the competitors the user names
  (or find competitors: search for coaching session-plan tools and drill libraries).
- If the Ahrefs plan allows: `site-explorer-referring-domains` and `site-explorer-organic-competitors`.
  If not, say which calls were refused and use WebSearch footprints instead.
- Output: current DR, competitors' DR, and a "link gap" list of domains linking to 2+ competitors
  but not to us. Append the good ones as prospects (tactic `link-gap`).

### prospect
- Delegate to the `link-prospector` subagent with the tactic and count. For more than 30, run
  two or three subagents in parallel on different sports or footprints.
- Dedupe the returned rows against the tracker by domain, then append them.
- Show the top 10 as a table: domain, DR, score, why.

### pitch
- Choose `status=prospect` rows by highest score, skipping any with blank notes.
- For each one, WebFetch the target page to grab one genuinely specific detail, then fill
  the matching template in `seo/backlinks/outreach-templates.md`. Keep it under 120 words.
  Point to the most relevant linkable asset, not the homepage.
- Save the drafts and set `status=drafted`. When the user confirms they sent them, set
  `status=pitched` and `pitch_sent=<date>`.

### follow-up
- For `status=pitched` with pitch_sent ≥5 days ago and no follow_up_sent: draft the single
  follow-up. Rows with a follow-up older than 7 days and no reply become `status=no-reply`.

### verify
- Run `node seo/backlinks/scripts/check-links.mjs --write`.
  (Use `--all` to scan every prospect URL for links you weren't told about.)
- Report new live links, lost links and nofollow/sponsored links.

### report
- From the tracker, give counts by status and tactic, win rate (live ÷ pitched), new live
  links this week, and current DR versus the 5 Dec 2026 baseline of 6.
- Finish with the three highest-leverage actions for next week. Include an asset suggestion
  if win rates are below 5%, because that usually means we have nothing worth linking to yet.
