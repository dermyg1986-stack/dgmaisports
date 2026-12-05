#!/usr/bin/env node
// DrillPitch SEO autopilot: one weekly run.
//
//   node seo/autopilot/run.mjs            full run (writes files)
//   node seo/autopilot/run.mjs --dry-run  fetch + print, write nothing
//   node seo/autopilot/run.mjs --no-ai    skip Claude (no pitches/briefs)
//
// Env: AHREFS_API_KEY (required), ANTHROPIC_API_KEY (for pitches + briefs).
// Free Ahrefs plan → DR tracking only. Lite+ unlocks link gap, broken links,
// rankings and winnable-keyword discovery automatically.
import { readFile, writeFile, mkdir, readdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Ahrefs } from "./lib/ahrefs.mjs";
import { csvToObjects, objectsToCsv } from "./lib/csv.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(here, "..", "..");
const P = {
  config: path.join(here, "config.json"),
  tracker: process.env.TRACKER || path.join(ROOT, "seo/backlinks/tracker.csv"),
  profile: path.join(ROOT, "seo/backlinks/site-profile.md"),
  templates: path.join(ROOT, "seo/backlinks/outreach-templates.md"),
  playbook: path.join(ROOT, "seo/backlinks/playbook.md"),
  snapshots: path.join(ROOT, "seo/data/snapshots"),
  reports: path.join(ROOT, "seo/reports"),
  briefs: path.join(ROOT, "seo/content-briefs"),
  drafts: path.join(ROOT, "seo/backlinks/drafts"),
  checker: path.join(ROOT, "seo/backlinks/scripts/check-links.mjs"),
};

const args = new Set(process.argv.slice(2));
const DRY = args.has("--dry-run");
const NO_AI = args.has("--no-ai");
const today = process.env.RUN_DATE || new Date().toISOString().slice(0, 10);
const yesterday = new Date(Date.parse(today) - 86400000).toISOString().slice(0, 10);
const log = (...a) => console.log("•", ...a);
const notes = []; // things the owner should know, rendered into the report

const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);
const rootDomain = (d) => d.toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "");

async function write(file, content) {
  if (DRY) return log(`[dry-run] would write ${path.relative(ROOT, file)}`);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, content);
}

async function latestSnapshot() {
  if (!existsSync(P.snapshots)) return null;
  const files = (await readdir(P.snapshots)).filter((f) => f.endsWith(".json") && f.slice(0, 10) < today).sort();
  return files.length ? JSON.parse(await readFile(path.join(P.snapshots, files.at(-1)), "utf8")) : null;
}

/** Score a link prospect 0–100 (relevance is judged later by a human/Claude). */
function scoreProspect({ dr = 0, competitorsLinking = 1, tactic }) {
  const tacticBonus = { "link-gap": 10, "broken-link": 15 }[tactic] ?? 0;
  return Math.min(100, Math.round(35 + Math.min(dr, 80) * 0.5 + (competitorsLinking - 1) * 8 + tacticBonus));
}

async function main() {
  const config = JSON.parse(await readFile(P.config, "utf8"));
  const target = config.target;
  const ahrefs = new Ahrefs({ unitBudget: config.limits.maxAhrefsUnitsPerRun });
  const prev = await latestSnapshot();
  const snap = { date: today, target, plan: "unknown", dr: {}, backlinks: null, refdomains: null,
    competitors: [], rankings: null, winnable: null, prospectsAdded: 0, pitchesDrafted: 0, briefs: [] };

  // 1. Plan + authority
  try {
    const sub = await ahrefs.subscription();
    snap.plan = sub?.limits_and_usage?.subscription ?? "unknown";
  } catch (e) { notes.push(`Could not read Ahrefs subscription: ${e.message}`); }
  log(`Ahrefs plan: ${snap.plan}`);

  let competitors = config.competitors.map(rootDomain);
  if (!competitors.length) {
    const oc = await ahrefs.optional(() => ahrefs.organicCompetitors(target, config.country, yesterday, 8));
    competitors = (oc?.competitors || []).map((c) => rootDomain(c.competitor_domain || "")).filter((d) => d && d !== target);
    if (!competitors.length) notes.push("No competitors configured. Add 3–5 competitor domains to `seo/autopilot/config.json` to unlock link-gap prospecting.");
  }
  snap.competitors = competitors;

  snap.dr = await ahrefs.domainRatingFree([target, ...competitors]);
  log("Domain Rating:", snap.dr);

  // 2. Our backlink profile (paid)
  const stats = await ahrefs.optional(() => ahrefs.backlinksStats(target, yesterday));
  if (stats) snap.backlinks = stats.metrics;
  const ourRd = await ahrefs.optional(() => ahrefs.refdomains(target, { limit: 500 }));
  if (ourRd) snap.refdomains = ourRd.refdomains.map((r) => ({ domain: r.domain, dr: r.domain_rating }));
  const ourDomains = new Set((snap.refdomains || []).map((r) => rootDomain(r.domain)));

  // 3. Prospects: link gap + broken links on competitors (paid)
  const tracker = csvToObjects(await readFile(P.tracker, "utf8"));
  const known = new Set(tracker.rows.map((r) => rootDomain(r.domain)));
  const newProspects = [];

  if (competitors.length && ourRd) {
    const counts = new Map();
    for (const comp of competitors.slice(0, 5)) {
      const rd = await ahrefs.optional(() => ahrefs.refdomains(comp, { limit: config.limits.refdomainsPerCompetitor, minDR: config.linkGap.minDR }));
      for (const r of rd?.refdomains || []) {
        const d = rootDomain(r.domain);
        const e = counts.get(d) || { dr: r.domain_rating, comps: new Set() };
        e.comps.add(comp);
        counts.set(d, e);
      }
    }
    for (const [d, e] of counts) {
      if (e.comps.size < config.linkGap.minCompetitorsLinking || ourDomains.has(d) || known.has(d) || d === target) continue;
      const p = { domain: d, dr: e.dr, competitorsLinking: e.comps.size, tactic: "link-gap",
        target_url: `https://${d}/`, notes: `Links to ${[...e.comps].join(", ")} but not us. Find the linking page and pitch an equivalent asset.` };
      newProspects.push(p); known.add(d);
    }
    for (const comp of competitors.slice(0, 3)) {
      const bb = await ahrefs.optional(() => ahrefs.brokenBacklinks(comp, 50));
      for (const b of bb?.backlinks || []) {
        const d = rootDomain(new URL(b.url_from).hostname);
        if (known.has(d) || ourDomains.has(d)) continue;
        newProspects.push({ domain: d, dr: b.domain_rating_source, competitorsLinking: 1, tactic: "broken-link",
          target_url: b.url_from, notes: `Dead link to ${b.url_to} (anchor "${b.anchor}") on "${b.title}". Offer our equivalent page.` });
        known.add(d);
      }
    }
  }
  for (const p of newProspects) {
    tracker.rows.push({ date_found: today, domain: p.domain, target_url: p.target_url, tactic: p.tactic,
      dr: String(Math.round(p.dr ?? 0)), relevance: "unchecked", score: String(scoreProspect(p)), contact: "",
      status: "prospect", pitch_sent: "", follow_up_sent: "", live_link_url: "", notes: p.notes });
  }
  snap.prospectsAdded = newProspects.length;
  log(`New prospects: ${newProspects.length}`);

  // 4. Rankings + winnable keywords (paid)
  const ok = await ahrefs.optional(() => ahrefs.organicKeywords(target, config.country, yesterday, 300));
  if (ok) snap.rankings = ok.keywords.map((k) => ({ keyword: k.keyword, pos: k.best_position, url: k.best_position_url, volume: k.volume, traffic: k.sum_traffic }));
  const wk = await ahrefs.optional(() => ahrefs.winnableKeywords(config.seedKeywords, config.country, { limit: config.limits.keywordIdeasPerRun, ...config.winnableKeyword }));
  if (wk) snap.winnable = wk.keywords;

  const ranked = new Map((snap.rankings || []).map((k) => [k.keyword, k.pos]));
  const striking = (snap.rankings || []).filter((k) => k.pos >= 4 && k.pos <= 20).sort((a, b) => (b.volume ?? 0) - (a.volume ?? 0));
  const briefQueue = [
    ...striking.map((k) => ({ ...k, why: `We rank #${k.pos}. Improving this page could reach the top 3.` })),
    ...(snap.winnable || []).filter((k) => !(ranked.get(k.keyword) <= 3)).map((k) => ({ ...k, why: "Low competition: a low-DR site already ranks top 10." })),
    ...config.seedKeywords.map((keyword) => ({ keyword, why: "Seed topic from config.json (Ahrefs keyword data adds better targets on Lite+)." })),
  ];

  // 5. Claude: pitches + briefs
  const aiAvailable = !NO_AI && (process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN || existsSync(path.join(process.env.HOME || "", ".config/anthropic")));
  if (!aiAvailable && !NO_AI) notes.push("ANTHROPIC_API_KEY not set, so no email drafts or content briefs this week.");
  if (aiAvailable) {
    const { draftPitches, contentBrief } = await import("./lib/claude.mjs");
    const [profile, templates, playbook] = await Promise.all([P.profile, P.templates, P.playbook].map((f) => readFile(f, "utf8")));

    const toPitch = tracker.rows.filter((r) => r.status === "prospect" && r.notes)
      .sort((a, b) => Number(b.score) - Number(a.score)).slice(0, config.limits.pitchesPerRun);
    if (toPitch.length) {
      try {
        const pitches = await draftPitches({ model: config.claudeModel, profile, templates, playbook,
          prospects: toPitch.map(({ domain, target_url, tactic, dr, notes }) => ({ domain, target_url, tactic, dr, notes })) });
        const allowed = new Set(toPitch.map((r) => rootDomain(r.domain)));
        for (const p of pitches.filter((x) => allowed.has(rootDomain(x.domain)))) {
          await write(path.join(P.drafts, today, `${slug(p.domain)}.md`),
            `To: (find contact on ${p.domain})\nSubject: ${p.subject}\n\n${p.body}\n\n<!-- asset: ${p.asset_url} -->\n`);
          const row = tracker.rows.find((r) => rootDomain(r.domain) === rootDomain(p.domain));
          if (row) row.status = "drafted";
        }
        snap.pitchesDrafted = tracker.rows.filter((r) => r.status === "drafted" && allowed.has(rootDomain(r.domain))).length;
        log(`Drafted ${snap.pitchesDrafted} pitches`);
      } catch (e) { notes.push(`Pitch drafting failed: ${e.message}`); }
    }

    const done = new Set(existsSync(P.briefs) ? (await readdir(P.briefs)).map((f) => f.slice(11).replace(/\.md$/, "")) : []);
    for (const k of briefQueue.filter((k) => !done.has(slug(k.keyword))).slice(0, config.limits.briefsPerRun)) {
      try {
        const md = await contentBrief({ model: config.claudeModel, profile, keyword: k });
        const file = path.join(P.briefs, `${today}-${slug(k.keyword)}.md`);
        await write(file, `<!-- why: ${k.why} -->\n${md}\n`);
        snap.briefs.push({ keyword: k.keyword, why: k.why, file: path.relative(ROOT, file) });
        done.add(slug(k.keyword));
        log(`Brief: ${k.keyword}`);
      } catch (e) { notes.push(`Brief for "${k.keyword}" failed: ${e.message}`); }
    }
  }

  // 6. Save tracker, verify live links
  await write(P.tracker, objectsToCsv(tracker.header, tracker.rows));
  if (!DRY) {
    try { execFileSync(process.execPath, [P.checker, "--write"], { stdio: "inherit", env: { ...process.env, TRACKER: P.tracker } }); }
    catch (e) { notes.push(`Live-link check failed: ${e.message}`); }
  }
  const after = csvToObjects(DRY ? objectsToCsv(tracker.header, tracker.rows) : await readFile(P.tracker, "utf8"));

  // 7. Snapshot + report
  snap.ahrefsUnitsUsed = ahrefs.unitsUsed;
  snap.unavailable = [...ahrefs.unavailable];
  if (snap.unavailable.length) notes.push(`Ahrefs plan (${snap.plan}) blocked: ${snap.unavailable.join(", ")}. Upgrade to Lite or above to unlock link gap, broken-link prospects, rank tracking and winnable keywords.`);
  await write(path.join(P.snapshots, `${today}.json`), JSON.stringify(snap, null, 2));
  const report = renderReport({ snap, prev, tracker: after.rows, striking, config });
  await write(path.join(P.reports, `${today}.md`), report);
  console.log("\n" + report);
}

function delta(now, before) {
  if (now == null) return "n/a";
  if (before == null) return `${now}`;
  const d = Math.round((now - before) * 10) / 10;
  return `${now} (${d >= 0 ? "+" : ""}${d})`;
}

function renderReport({ snap, prev, tracker, striking, config }) {
  const by = (s) => tracker.filter((r) => r.status === s).length;
  const pitched = by("pitched") + by("live") + by("won") + by("lost") + by("no-reply") + by("rejected");
  const live = by("live");
  const prevRd = new Set((prev?.refdomains || []).map((r) => r.domain));
  const newRd = (snap.refdomains || []).filter((r) => prev?.refdomains && !prevRd.has(r.domain));
  const lostRd = prev?.refdomains && snap.refdomains ? prev.refdomains.filter((r) => !snap.refdomains.some((x) => x.domain === r.domain)) : [];
  const top = tracker.filter((r) => r.status === "prospect").sort((a, b) => Number(b.score) - Number(a.score)).slice(0, 10);

  return `# SEO autopilot: ${snap.date}

## Scorecard
| Metric | This week (change) |
|---|---|
| Domain Rating (${snap.target}) | ${delta(snap.dr[snap.target], prev?.dr?.[snap.target])} |
| Referring domains | ${delta(snap.backlinks?.live_refdomains, prev?.backlinks?.live_refdomains)} |
| Keywords ranking | ${delta(snap.rankings?.length, prev?.rankings?.length)} |
| Keywords in top 3 | ${delta(snap.rankings?.filter((k) => k.pos <= 3).length, prev?.rankings?.filter((k) => k.pos <= 3).length)} |
| Live links from outreach | ${live} |
| Outreach win rate | ${pitched ? Math.round((live / pitched) * 100) + "%" : "n/a"} (${live}/${pitched}) |
| Ahrefs units used | ${snap.ahrefsUnitsUsed} |

${Object.keys(snap.dr).length > 1 ? "### Competitor Domain Rating\n" + Object.entries(snap.dr).map(([d, v]) => `- ${d}: ${v}`).join("\n") + "\n" : ""}
${newRd.length ? "### New referring domains\n" + newRd.map((r) => `- ${r.domain} (DR ${r.dr})`).join("\n") + "\n" : ""}${lostRd.length ? "### Lost referring domains\n" + lostRd.map((r) => `- ${r.domain} (DR ${r.dr})`).join("\n") + "\n" : ""}
## Striking distance (positions 4–20)
${striking.length ? striking.slice(0, 15).map((k) => `- **${k.keyword}**: #${k.pos}, ${k.volume ?? "?"} searches/mo → ${k.url}`).join("\n") : "_No ranking data (needs Ahrefs Lite+ or no rankings yet)._"}

## Winnable keywords to target next
${snap.winnable?.length ? snap.winnable.slice(0, 15).map((k) => `- **${k.keyword}**: vol ${k.volume}, KD ${k.difficulty}, traffic potential ${k.traffic_potential}`).join("\n") : "_Needs Ahrefs Lite+ (Keywords Explorer)._"}

## Content briefs written this week
${snap.briefs.length ? snap.briefs.map((b) => `- [${b.keyword}](../../${b.file}): ${b.why}`).join("\n") : "_None._"}

## Backlinks
- New prospects found: **${snap.prospectsAdded}**
- Email drafts written: **${snap.pitchesDrafted}** → \`seo/backlinks/drafts/${snap.date}/\`
- Tracker: ${["prospect", "drafted", "pitched", "live", "lost", "no-reply", "rejected"].map((s) => `${s} ${by(s)}`).join(" · ")}

Top prospects waiting:
${top.length ? top.map((r) => `- ${r.domain} (DR ${r.dr}, score ${r.score}, ${r.tactic})`).join("\n") : "_None._"}

## Your actions this week
1. Review and send the drafts in \`seo/backlinks/drafts/${snap.date}/\`, then set those rows to \`pitched\` with today's date in \`tracker.csv\`.
2. Publish or upgrade one page from this week's content briefs. Rankings come from pages that exist, and the site's code isn't in this repo.
${notes.map((n, i) => `${i + 3}. ${n}`).join("\n")}
`;
}

main().catch((e) => { console.error(e); process.exit(1); });
