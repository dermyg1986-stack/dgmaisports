# DrillPitch Backlink Playbook

## The honest rule: Claude can't "make" backlinks
A backlink exists only when **another site's owner chooses to link to you**.
Claude Code's job here is the heavy lifting around that decision:
finding the right sites, checking they're worth it, writing a pitch that
gives the site owner a reason to say yes, tracking replies and checking the
link went live.

Anything that skips the human decision, such as paid links, link networks
(PBNs), comment or forum spam, automated directory blasts or link exchanges
at scale, breaks [Google's spam policies](https://developers.google.com/search/docs/essentials/spam-policies#link-spam).
At DR 6 a manual penalty would set the site back further than having no links at all.
**This toolkit won't do those things.**

## How to judge a link (scoring used by the skill, 0–100)
| Factor | Weight | Why |
|---|---|---|
| Topical relevance (coaching, PE, youth sport) | 35 | Google weighs relevance above raw authority |
| Real audience: organic traffic or an active community | 20 | Links that send coaches beat links that only add "juice" |
| Authority (Ahrefs DR / UR of the page) | 20 | DR 20–60 is the sweet spot for a new site, and DR 80+ is a bonus |
| Likelihood of yes | 15 | Resource pages and listicles say yes far more than news sites |
| Link placement (editorial, in-content, followed) | 10 | Footer, sidebar and author-bio links count for less |

Reject: DR < 5 with no traffic, casinos, essay mills, "write for us" link farms,
sites that sell links openly, and non-English sites (until expanding).

## Tactics ranked for a DR-6 coaching site

### Tier 1: start this week (high yes-rate)
1. **"Best tools/websites for coaches" listicles.** Ask to be added.
   *Seed example:* LoveAdmin, "Nine best websites for grassroots football coaches" (DR 63) — https://loveadmin.com/?p=6698
2. **Resource and "useful links" pages** on club, league, county FA and school PE sites.
   Search with: `"useful links" coaching football club`, `intitle:resources "coaching" u12`.
   *Seed examples:* Cambridgeshire FA coaching practices (DR 32), Hunts FA (DR 24), TeamStats grassroots hub (DR 42).
3. **Tool and startup directories that editors review** (not mass directories):
   Product Hunt, SaaSHub, AlternativeTo (list it as an alternative to existing coaching apps), G2/Capterra listings.
4. **Unlinked brand mentions.** Search `"DrillPitch" -site:drillpitch.com` and ask for the mention to be linked.

### Tier 2: next 1–3 months (needs one strong asset)
5. **Digital PR / original data**: a "State of Grassroots Coaching 2027" survey or an anonymised analysis of sessions generated. Pitch it to Tes, local press, the grassroots football press, and coaching podcasts.
6. **Expert commentary (journalist requests)**: answer coaching and youth-sport requests on Qwoted, Featured.com and #journorequest on X/Bluesky. A UK-qualified coach quote earns links from news sites.
7. **Guest articles on real coaching blogs** (one useful article each, with one contextual link). No "write for us" farms.
8. **Podcast guesting.** Grassroots coaching podcasts link to guests in their show notes.
9. **Broken-link building.** Find dead drill and session links on coaching resource pages, then offer the equivalent DrillPitch page.

### Tier 3: long-term moat
10. **Embeddable "drill of the week" widget** for club websites, with a credit link.
11. **Partnerships**: free club accounts in exchange for a "Coaching partner" listing; sponsoring local leagues and tournaments (sponsor pages link out).
12. **Coach-education providers**: get used as a recommended tool in course materials.

## Cadence and targets
- 20–30 personalised pitches per week. Quality over volume.
- Expect a 5–15% win rate: roughly 2–4 new referring domains a week.
- Goal: DR 6 → 20+ in 6 months, with 40+ relevant referring domains.

## Weekly loop (what `/backlinks` runs)
1. `prospect`: find 30–50 candidates for one tactic, then score and dedupe them against the tracker.
2. `pitch`: draft personalised emails for the top 20 (drafts only; you review and send).
3. `follow-up`: one polite follow-up after 5–7 days, then stop.
4. `verify`: run the link checker on everything marked `won`.
5. `report`: new referring domains, win rate by tactic, and next week's focus.
