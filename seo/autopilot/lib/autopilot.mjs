// One autopilot run: sitemap -> IndexNow for new/changed pages -> rotating on-page audit -> report.
import { readSitemap } from "./sitemap.mjs";
import { auditUrl } from "./audit.mjs";
import { submitIndexNow } from "./indexnow.mjs";

export async function runAutopilot({ config, db, fetchImpl = fetch, now = new Date(), log = console.log, indexNow = true }) {
  const started = Date.now();
  const runDate = now.toISOString().slice(0, 10);
  const nowIso = now.toISOString();

  const [sitemap, state] = await Promise.all([readSitemap(config.sitemap, { fetchImpl }), db.state()]);
  const known = new Map((state.pages || []).map((p) => [p.url, p]));
  log(`sitemap: ${sitemap.length} URLs; ${known.size} already known`);

  // 1. IndexNow: anything new, or whose <lastmod> changed since we last pinged.
  const changed = sitemap.filter((u) => { const k = known.get(u.url); return !k || !k.indexnow_at || k.lastmod !== u.lastmod; });
  const toPing = changed.slice(0, config.maxIndexNowPerRun).map((u) => u.url);
  let indexnow = { submitted: 0, status: "skipped" };
  if (indexNow && toPing.length) {
    try { indexnow = await submitIndexNow(toPing, { site: config.site, key: config.indexNowKey, fetchImpl }); }
    catch (e) { indexnow = { submitted: 0, status: e.message }; }
  }
  log(`IndexNow: ${toPing.length} new/changed URLs -> ${indexnow.status}`);
  const pinged = new Set(indexnow.submitted ? toPing : []);

  // 2. Audit: never-audited pages first, then the oldest audits.
  const queue = [...sitemap].sort((a, b) => String(known.get(a.url)?.audited_at || "").localeCompare(String(known.get(b.url)?.audited_at || "")))
    .slice(0, config.auditPagesPerRun);
  const results = [];
  let next = 0;
  const worker = async () => {
    while (next < queue.length && Date.now() - started < config.timeBudgetMs) {
      const u = queue[next++];
      results.push(await auditUrl(u.url, { config, fetchImpl }));
    }
  };
  await Promise.all(Array.from({ length: config.auditConcurrency }, worker));
  log(`audited ${results.length} pages`);
  const audited = new Map(results.map((r) => [r.url, r]));

  // 3. Save page state.
  const pages = sitemap.map((u) => {
    const r = audited.get(u.url);
    return {
      url: u.url, lastmod: u.lastmod,
      indexnow_at: pinged.has(u.url) ? nowIso : null,
      audited_at: r ? nowIso : null,
      http_status: r ? r.status : null,
      issues: r ? r.issues : null,
      title: r ? r.title : null,
    };
  });

  // Current picture across the whole site = fresh results + last known results for the rest.
  const current = sitemap.map((u) => audited.get(u.url) || { url: u.url, issues: known.get(u.url)?.issues || [] , stale: !known.get(u.url)?.audited_at });
  const counts = {};
  for (const p of current) for (const i of p.issues || []) counts[i.type] = (counts[i.type] || 0) + 1;
  const newProblems = results.filter((r) => {
    const before = new Set((known.get(r.url)?.issues || []).map((i) => i.type));
    return known.get(r.url)?.audited_at && r.issues.some((i) => !before.has(i.type));
  });
  const coverage = current.filter((p) => !p.stale).length;

  const snapshot = {
    sitemapUrls: sitemap.length, indexnow: { ...indexnow, candidates: changed.length },
    audited: results.length, coverage, issueCounts: counts,
    metrics: { thisWeek: state.metrics_this || null, prevWeek: state.metrics_prev || null },
    seconds: Math.round((Date.now() - started) / 1000),
  };
  const report = renderReport({ runDate, snapshot, results, newProblems, current, prev: state.prev_run?.data });
  await db.save(runDate, pages, snapshot, report);
  return { snapshot, report };
}

const SEVERE = ["http error", "fetch failed", "noindex on a sitemap page", "sitemap URL redirects", "missing title", "title cut off with ...",
  "more than one <title>", "canonical points to another URL", "missing meta description", "description cut off with ..."];

function renderReport({ runDate, snapshot: s, results, newProblems, current, prev }) {
  const L = [`# DrillPitch SEO autopilot: ${runDate}`, ""];
  const m = s.metrics.thisWeek, pm = s.metrics.prevWeek;
  if (m) {
    const v = (o) => Object.values(o?.visits_by_channel || {}).reduce((a, b) => a + Number(b || 0), 0);
    L.push("## Business (last 7 days vs the 7 before)",
      `- Site visits: ${v(m)} (was ${v(pm)})`,
      `- Visits from search engines: ${m.visits_by_channel?.search ?? 0} (was ${pm?.visits_by_channel?.search ?? 0})`,
      `- Purchases: ${m.purchases ?? 0} (was ${pm?.purchases ?? 0}); new subscriptions: ${m.new_subscriptions ?? 0}; free sign-ups: ${m.free_signups ?? 0}`, "");
  }
  L.push("## What the autopilot did",
    `- Read ${s.sitemapUrls} URLs from the sitemap.`,
    `- IndexNow: ${s.indexnow.submitted} new or updated pages sent to Bing/Yandex (HTTP ${s.indexnow.status}).`,
    `- Checked ${s.audited} pages this run; ${s.coverage}/${s.sitemapUrls} pages have been checked at least once.`, "");
  const sev = SEVERE.filter((t) => s.issueCounts[t]);
  L.push("## Fix first (these cost rankings)");
  if (!sev.length) L.push("- Nothing serious found. 👍");
  for (const t of sev) {
    const urls = current.filter((p) => (p.issues || []).some((i) => i.type === t)).slice(0, 8);
    L.push(`- **${t}**: ${s.issueCounts[t]} page(s)`);
    for (const p of urls) L.push(`  - ${p.url} ${p.issues.find((i) => i.type === t).detail || ""}`.trimEnd());
  }
  L.push("", "## Smaller issues");
  const minor = Object.entries(s.issueCounts).filter(([t]) => !SEVERE.includes(t)).sort((a, b) => b[1] - a[1]);
  if (!minor.length) L.push("- None.");
  for (const [t, n] of minor) L.push(`- ${t}: ${n} page(s)`);
  if (newProblems.length) {
    L.push("", "## New since the last check");
    for (const r of newProblems.slice(0, 15)) L.push(`- ${r.url}: ${r.issues.map((i) => i.type).join(", ")}`);
  }
  if (prev?.issueCounts) {
    const before = Object.values(prev.issueCounts).reduce((a, b) => a + b, 0), after = Object.values(s.issueCounts).reduce((a, b) => a + b, 0);
    L.push("", `Total issues: ${after} (previous run: ${before}).`);
  }
  return L.join("\n");
}
