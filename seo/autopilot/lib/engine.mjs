// SEO autopilot engine: one weekly run, independent of where data is stored.
// Used by the CLI (run.mjs) and the Netlify background function.
import { checkUrl } from "./linkcheck.mjs";

const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);
const rootDomain = (d) => String(d).toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "");
const isoDay = (ms) => new Date(ms).toISOString().slice(0, 10);

function scoreProspect({ dr = 0, competitorsLinking = 1, tactic }) {
  const tacticBonus = { "link-gap": 10, "broken-link": 15 }[tactic] ?? 0;
  return Math.min(100, Math.round(35 + Math.min(dr, 80) * 0.5 + (competitorsLinking - 1) * 8 + tacticBonus));
}

/**
 * @param {object} o
 * @param {object} o.config  parsed config.json
 * @param {object} o.store   fileStore() or supabaseStore()
 * @param {import("./ahrefs.mjs").Ahrefs} o.ahrefs
 * @param {object|null} o.ai  { draftPitches, contentBrief } or null to skip Claude
 */
export async function runAutopilot({ config, store, ahrefs, ai = null, today = isoDay(Date.now()), log = console.log, checkLinks = true }) {
  const yesterday = isoDay(Date.parse(today) - 86400000);
  const notes = [];
  const target = config.target;
  const prev = await store.getPrevSnapshot(today);
  const snap = { date: today, target, plan: "unknown", dr: {}, backlinks: null, refdomains: null, competitors: [],
    rankings: null, winnable: null, business: null, businessPrev: null, prospectsAdded: 0, pitchesDrafted: 0, briefs: [], linkChecks: [] };

  // 1. Business metrics (Supabase only): did SEO move the needle on visits and sales?
  try {
    const end = new Date(Date.parse(today)).toISOString();
    const wk = 7 * 86400000;
    snap.business = await store.businessMetrics(new Date(Date.parse(today) - wk).toISOString(), end);
    snap.businessPrev = await store.businessMetrics(new Date(Date.parse(today) - 2 * wk).toISOString(), new Date(Date.parse(today) - wk).toISOString());
  } catch (e) { notes.push(`Business metrics unavailable: ${e.message}`); }

  // 2. Plan + authority
  try { snap.plan = (await ahrefs.subscription())?.limits_and_usage?.subscription ?? "unknown"; }
  catch (e) { notes.push(`Could not read Ahrefs subscription: ${e.message}`); }
  log(`Ahrefs plan: ${snap.plan}`);

  let competitors = (config.competitors || []).map(rootDomain);
  if (!competitors.length) {
    const oc = await ahrefs.optional(() => ahrefs.organicCompetitors(target, config.country, yesterday, 8));
    competitors = (oc?.competitors || []).map((c) => rootDomain(c.competitor_domain || "")).filter((d) => d && d !== target);
    if (!competitors.length) notes.push("No competitors configured. Add 3–5 competitor domains to `config.json` to unlock link-gap prospecting.");
  }
  snap.competitors = competitors;
  snap.dr = await ahrefs.domainRatingFree([target, ...competitors]);
  log("Domain Rating:", JSON.stringify(snap.dr));

  // 3. Our backlink profile (paid)
  const stats = await ahrefs.optional(() => ahrefs.backlinksStats(target, yesterday));
  if (stats) snap.backlinks = stats.metrics;
  const ourRd = await ahrefs.optional(() => ahrefs.refdomains(target, { limit: 500 }));
  if (ourRd) snap.refdomains = ourRd.refdomains.map((r) => ({ domain: r.domain, dr: r.domain_rating }));
  const ourDomains = new Set((snap.refdomains || []).map((r) => rootDomain(r.domain)));

  // 4. Prospects: competitor link gap + broken links (paid)
  const prospects = await store.getProspects();
  const known = new Set(prospects.map((r) => rootDomain(r.domain)));
  const fresh = [];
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
      fresh.push({ domain: d, dr: e.dr, competitorsLinking: e.comps.size, tactic: "link-gap", target_url: `https://${d}/`,
        notes: `Links to ${[...e.comps].join(", ")} but not us. Find the linking page and pitch an equivalent asset.` });
      known.add(d);
    }
    for (const comp of competitors.slice(0, 3)) {
      const bb = await ahrefs.optional(() => ahrefs.brokenBacklinks(comp, 50));
      for (const b of bb?.backlinks || []) {
        const d = rootDomain(new URL(b.url_from).hostname);
        if (known.has(d) || ourDomains.has(d)) continue;
        fresh.push({ domain: d, dr: b.domain_rating_source, competitorsLinking: 1, tactic: "broken-link", target_url: b.url_from,
          notes: `Dead link to ${b.url_to} (anchor "${b.anchor}") on "${b.title}". Offer our equivalent page.` });
        known.add(d);
      }
    }
  }
  for (const p of fresh) {
    prospects.push({ date_found: today, domain: p.domain, target_url: p.target_url, tactic: p.tactic,
      dr: String(Math.round(p.dr ?? 0)), relevance: "unchecked", score: String(scoreProspect(p)), contact: "",
      status: "prospect", pitch_sent: "", follow_up_sent: "", live_link_url: "", notes: p.notes });
  }
  snap.prospectsAdded = fresh.length;
  log(`New prospects: ${fresh.length}`);

  // 5. Rankings + winnable keywords (paid)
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

  // 6. Claude: outreach drafts + content briefs
  if (ai) {
    const ctx = await store.getContext();
    const toPitch = prospects.filter((r) => r.status === "prospect" && r.notes)
      .sort((a, b) => Number(b.score) - Number(a.score)).slice(0, config.limits.pitchesPerRun);
    if (toPitch.length) {
      try {
        const allowed = new Set(toPitch.map((r) => rootDomain(r.domain)));
        const pitches = await ai.draftPitches({ model: config.claudeModel, ...ctx,
          prospects: toPitch.map(({ domain, target_url, tactic, dr, notes }) => ({ domain, target_url, tactic, dr, notes })) });
        for (const p of pitches.filter((x) => allowed.has(rootDomain(x.domain)))) {
          const row = prospects.find((r) => rootDomain(r.domain) === rootDomain(p.domain));
          if (!row || row.status !== "prospect") continue;
          await store.saveDraft({ run_date: today, domain: row.domain, subject: p.subject, body: p.body, asset_url: p.asset_url });
          row.status = "drafted";
          snap.pitchesDrafted++;
        }
        log(`Drafted ${snap.pitchesDrafted} pitches`);
      } catch (e) { notes.push(`Pitch drafting failed: ${e.message}`); }
    }
    const done = await store.getBriefSlugs();
    for (const k of briefQueue.filter((k) => !done.has(slug(k.keyword))).slice(0, config.limits.briefsPerRun)) {
      try {
        const markdown = await ai.contentBrief({ model: config.claudeModel, profile: ctx.profile, keyword: k });
        const where = await store.saveBrief({ slug: slug(k.keyword), run_date: today, keyword: k.keyword, why: k.why, markdown });
        snap.briefs.push({ keyword: k.keyword, why: k.why, where });
        done.add(slug(k.keyword));
        log(`Brief: ${k.keyword}`);
      } catch (e) { notes.push(`Brief for "${k.keyword}" failed: ${e.message}`); }
    }
  } else {
    notes.push("Claude is not configured (ANTHROPIC_API_KEY), so no email drafts or content briefs this week.");
  }

  // 7. Verify links we've won
  if (checkLinks) {
    for (const r of prospects.filter((r) => ["won", "live"].includes(r.status) && (r.live_link_url || r.target_url))) {
      const url = r.live_link_url || r.target_url;
      const res = await checkUrl(url, target);
      if (res.error) { snap.linkChecks.push({ domain: r.domain, result: `error: ${res.error}` }); continue; }
      if (res.links.length) { r.status = "live"; r.live_link_url = url; snap.linkChecks.push({ domain: r.domain, result: `live (${[...new Set(res.links.map((l) => l.type))].join("/")})` }); }
      else if (r.status === "live") { r.status = "lost"; snap.linkChecks.push({ domain: r.domain, result: "LOST" }); }
    }
  }
  await store.saveProspects(prospects);

  // 8. Snapshot + report
  snap.ahrefsUnitsUsed = ahrefs.unitsUsed;
  snap.unavailable = [...ahrefs.unavailable];
  if (snap.unavailable.length) notes.push(`Ahrefs plan (${snap.plan}) blocked: ${snap.unavailable.join(", ")}. Upgrade to Lite or above to unlock link gap, broken-link prospects, rank tracking and winnable keywords.`);
  await store.saveSnapshot(snap);
  const report = renderReport({ snap, prev, prospects, striking, notes, draftsAt: store.draftsLocation(today) });
  await store.saveReport(today, report);
  return { snap, report };
}

function delta(now, before) {
  if (now == null) return "n/a";
  if (before == null) return `${now}`;
  const d = Math.round((now - before) * 10) / 10;
  return `${now} (${d >= 0 ? "+" : ""}${d})`;
}

function businessSection(b, p) {
  if (!b) return "";
  const ch = (o, k) => o?.visits_by_channel?.[k] ?? 0;
  const total = (o) => Object.values(o?.visits_by_channel || {}).reduce((a, n) => a + n, 0);
  const money = (n) => `£${(n / 100).toFixed(2)}`;
  return `## Business (last 7 days vs the 7 days before)
| Metric | This week (change) |
|---|---|
| Visits from search engines | ${delta(ch(b, "search"), p && ch(p, "search"))} |
| All visits | ${delta(total(b), p && total(p))} |
| Search share of visits | ${total(b) ? Math.round((ch(b, "search") / total(b)) * 100) : 0}% |
| Purchases (paid) | ${delta(b.purchases, p?.purchases)} (${b.paid_purchases} paid) |
| Revenue | ${money(b.revenue_minor_units)}${p ? ` (last week ${money(p.revenue_minor_units)})` : ""} |
| New subscriptions | ${delta(b.new_subscriptions, p?.new_subscriptions)} · active ${b.active_subscriptions} |
| Free sign-ups | ${delta(b.free_signups, p?.free_signups)} |

${b.search_landing_pages?.length ? "Pages people land on from search:\n" + b.search_landing_pages.map((x) => `- ${x.path}: ${x.visits}`).join("\n") : "_No search landings this week. Every content brief you publish is a new way in._"}
`;
}

function renderReport({ snap, prev, prospects, striking, notes, draftsAt }) {
  const by = (s) => prospects.filter((r) => r.status === s).length;
  const pitched = ["pitched", "live", "won", "lost", "no-reply", "rejected"].reduce((a, s) => a + by(s), 0);
  const live = by("live");
  const prevRd = new Set((prev?.refdomains || []).map((r) => r.domain));
  const newRd = (snap.refdomains || []).filter((r) => prev?.refdomains && !prevRd.has(r.domain));
  const lostRd = prev?.refdomains && snap.refdomains ? prev.refdomains.filter((r) => !snap.refdomains.some((x) => x.domain === r.domain)) : [];
  const top = prospects.filter((r) => r.status === "prospect").sort((a, b) => Number(b.score) - Number(a.score)).slice(0, 10);

  return `# SEO autopilot: ${snap.date}

${businessSection(snap.business, snap.businessPrev)}
## SEO scorecard
| Metric | This week (change) |
|---|---|
| Domain Rating (${snap.target}) | ${delta(snap.dr[snap.target], prev?.dr?.[snap.target])} |
| Referring domains | ${delta(snap.backlinks?.live_refdomains, prev?.backlinks?.live_refdomains)} |
| Keywords ranking | ${delta(snap.rankings?.length, prev?.rankings?.length)} |
| Keywords in top 3 | ${delta(snap.rankings?.filter((k) => k.pos <= 3).length, prev?.rankings?.filter((k) => k.pos <= 3).length)} |
| Live links from outreach | ${live} |
| Outreach win rate | ${pitched ? Math.round((live / pitched) * 100) + "%" : "n/a"} (${live}/${pitched}) |
| Ahrefs units used | ${snap.ahrefsUnitsUsed} |

${Object.keys(snap.dr).length > 1 ? "### Competitor Domain Rating\n" + Object.entries(snap.dr).map(([d, v]) => `- ${d}: ${v}`).join("\n") + "\n" : ""}${newRd.length ? "### New referring domains\n" + newRd.map((r) => `- ${r.domain} (DR ${r.dr})`).join("\n") + "\n" : ""}${lostRd.length ? "### Lost referring domains\n" + lostRd.map((r) => `- ${r.domain} (DR ${r.dr})`).join("\n") + "\n" : ""}
## Striking distance (positions 4–20)
${striking.length ? striking.slice(0, 15).map((k) => `- **${k.keyword}**: #${k.pos}, ${k.volume ?? "?"} searches/mo → ${k.url}`).join("\n") : "_No ranking data (needs Ahrefs Lite+, or no rankings yet)._"}

## Winnable keywords to target next
${snap.winnable?.length ? snap.winnable.slice(0, 15).map((k) => `- **${k.keyword}**: vol ${k.volume}, KD ${k.difficulty}, traffic potential ${k.traffic_potential}`).join("\n") : "_Needs Ahrefs Lite+ (Keywords Explorer)._"}

## Content briefs written this week
${snap.briefs.length ? snap.briefs.map((b) => `- **${b.keyword}** (${b.where}): ${b.why}`).join("\n") : "_None._"}

## Backlinks
- New prospects found: **${snap.prospectsAdded}**
- Email drafts written: **${snap.pitchesDrafted}** → ${draftsAt}
- Pipeline: ${["prospect", "drafted", "pitched", "live", "lost", "no-reply", "rejected"].map((s) => `${s} ${by(s)}`).join(" · ")}
${snap.linkChecks.length ? "- Link checks: " + snap.linkChecks.map((c) => `${c.domain} ${c.result}`).join("; ") : ""}

Top prospects waiting:
${top.length ? top.map((r) => `- ${r.domain} (DR ${r.dr}, score ${r.score}, ${r.tactic})`).join("\n") : "_None._"}

## Your actions this week
1. Review and send the email drafts (${draftsAt}), then set those prospects' status to \`pitched\` and \`pitch_sent\` to today.
2. Publish one page from this week's content briefs. Pages that exist are what rank and sell.
${notes.map((n, i) => `${i + 3}. ${n}`).join("\n")}
`;
}
