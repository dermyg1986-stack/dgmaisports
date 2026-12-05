# DrillPitch backlink toolkit (Claude Code)

A white-hat link-building system run from Claude Code. Open this repo in Claude Code and type:

```
/backlinks audit                  # baseline + competitor link gap
/backlinks prospect listicle 30   # find & score prospects
/backlinks pitch 20               # personalised email drafts (you send)
/backlinks verify                 # check links are live
/backlinks report                 # weekly progress
/backlinks weekly                 # all of the above
```

| File | Purpose |
|---|---|
| `site-profile.md` | What DrillPitch offers. **Fill in the `FILL IN` / `ASSUMED` items first** |
| `playbook.md` | Tactics, scoring rubric, cadence, targets |
| `outreach-templates.md` | Email templates |
| `tracker.csv` | Every prospect and its status (open in Excel or Sheets) |
| `scripts/check-links.mjs` | Live-link verifier (`node seo/backlinks/scripts/check-links.mjs --write`) |
| `../../.claude/skills/backlinks/SKILL.md` | The `/backlinks` command |
| `../../.claude/agents/link-prospector.md` | Research subagent |

Status flow: `prospect → drafted → pitched → won → live` (or `no-reply` / `rejected` / `lost`).

Best results come from running it on your own machine (full web access), with the Ahrefs
connector on a paid plan for link-gap and broken-link data.

## Autopilot (coded)
`seo/autopilot` runs everything above weekly as a Netlify scheduled function, storing data in Supabase.
See `seo/autopilot-config.md` for setup.
