#!/usr/bin/env node
// Verifies backlinks recorded in tracker.csv are live.
// Usage: node seo/backlinks/scripts/check-links.mjs [--all] [--write]
//   default: checks rows with status won|live|lost
//   --all:   checks every row that has a target_url (finds links you didn't know about)
//   --write: updates status (live/lost) and live_link_url in tracker.csv
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { parseCsv, toCsv } from "../../autopilot/lib/csv.mjs";

const TARGET_DOMAIN = process.env.TARGET_DOMAIN || "drillpitch.com";
const here = path.dirname(fileURLToPath(import.meta.url));
const trackerPath = process.env.TRACKER || path.resolve(here, "..", "tracker.csv");
const args = new Set(process.argv.slice(2));

function findLinks(html) {
  const out = [];
  const re = /<a\b[^>]*>/gi;
  let m;
  while ((m = re.exec(html))) {
    const tag = m[0];
    const href = (tag.match(/href\s*=\s*["']([^"']+)["']/i) || [])[1];
    if (!href) continue;
    let host;
    try { host = new URL(href, "https://x.invalid").hostname.toLowerCase(); } catch { continue; }
    if (host !== TARGET_DOMAIN && !host.endsWith("." + TARGET_DOMAIN)) continue;
    const rel = ((tag.match(/rel\s*=\s*["']([^"']+)["']/i) || [])[1] || "").toLowerCase();
    const type = /sponsored/.test(rel) ? "sponsored" : /ugc/.test(rel) ? "ugc" : /nofollow/.test(rel) ? "nofollow" : "follow";
    out.push({ href, type });
  }
  return out;
}

async function check(url) {
  try {
    const res = await fetch(url, {
      redirect: "follow",
      signal: AbortSignal.timeout(20000),
      headers: { "user-agent": "Mozilla/5.0 (compatible; backlink-checker/1.0)" },
    });
    if (!res.ok) return { error: `HTTP ${res.status}` };
    const html = await res.text();
    const robotsNoindex = /<meta[^>]+name=["']robots["'][^>]+noindex/i.test(html);
    return { links: findLinks(html), robotsNoindex };
  } catch (e) {
    return { error: e.name === "TimeoutError" ? "timeout" : e.message };
  }
}

const rows = parseCsv(await readFile(trackerPath, "utf8"));
const [header, ...data] = rows;
const col = Object.fromEntries(header.map((h, i) => [h, i]));
const shouldCheck = (r) =>
  r[col.target_url] && (args.has("--all") || ["won", "live", "lost"].includes(r[col.status]));

let live = 0, lost = 0, errors = 0;
for (const r of data.filter(shouldCheck)) {
  const url = r[col.live_link_url] || r[col.target_url];
  const res = await check(url);
  if (res.error) {
    errors++;
    console.log(`?  ${r[col.domain].padEnd(28)} ${res.error}  ${url}`);
    continue;
  }
  if (res.links.length) {
    live++;
    const kinds = [...new Set(res.links.map((l) => l.type))].join("/");
    console.log(`✓  ${r[col.domain].padEnd(28)} ${res.links.length} link(s) [${kinds}]${res.robotsNoindex ? " (page is noindex!)" : ""}  ${url}`);
    if (args.has("--write")) { r[col.status] = "live"; r[col.live_link_url] = url; }
  } else {
    if (["won", "live"].includes(r[col.status])) {
      lost++;
      console.log(`✗  ${r[col.domain].padEnd(28)} link NOT found  ${url}`);
      if (args.has("--write")) r[col.status] = "lost";
    } else {
      console.log(`·  ${r[col.domain].padEnd(28)} no link yet  ${url}`);
    }
  }
}
console.log(`\nlive: ${live}  lost: ${lost}  errors: ${errors}`);
if (args.has("--write")) {
  await writeFile(trackerPath, toCsv([header, ...data]));
  console.log(`updated ${path.relative(process.cwd(), trackerPath)}`);
}
