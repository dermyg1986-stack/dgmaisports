// On-page checks for one URL. Returns { url, status, title, issues: [{ type, detail }] }.
import { UA } from "./sitemap.mjs";

const get = (h, re) => (h.match(re) || [])[1];
const metaContent = (h, attr, name) =>
  get(h, new RegExp(`<meta[^>]+${attr}=["']${name}["'][^>]+content=["']([^"']*)`, "i")) ??
  get(h, new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]+${attr}=["']${name}["']`, "i"));
const decode = (s) => s?.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, " ").trim();

export function auditHtml(url, html, { status = 200, headers = {}, config }) {
  const issues = [];
  const add = (type, detail = "") => issues.push({ type, detail: String(detail) });
  const head = html.split(/<\/head>/i)[0];
  const title = decode(get(head, /<title[^>]*>([\s\S]*?)<\/title>/i));
  const desc = decode(metaContent(head, "name", "description"));
  const canonical = get(head, /<link[^>]+rel=["']canonical["'][^>]+href=["']([^"']+)/i) ?? get(head, /<link[^>]+href=["']([^"']+)["'][^>]+rel=["']canonical/i);
  const robots = (metaContent(head, "name", "robots") || "") + " " + (headers["x-robots-tag"] || "");
  const h1 = (html.match(/<h1[\s>]/gi) || []).length;
  const titles = (html.match(/<title[\s>]/gi) || []).length;

  if (status >= 400) { add("http error", status); return { url, status, title, issues }; }
  if (/noindex/i.test(robots)) add("noindex on a sitemap page", robots.trim());
  if (!title) add("missing title");
  else {
    if (/(\.\.\.|…)$/.test(title)) add("title cut off with ...", title);
    if (title.length > config.title.max) add("title too long", `${title.length} chars`);
  }
  if (titles > 1) add("more than one <title>", titles);
  if (!desc) add("missing meta description");
  else {
    if (/(\.\.\.)$/.test(desc)) add("description cut off with ...");
    if (desc.length < config.description.min) add("description too short", `${desc.length} chars`);
    if (desc.length > config.description.max) add("description too long", `${desc.length} chars`);
  }
  if (h1 === 0) add("no <h1>"); else if (h1 > 1) add("more than one <h1>", h1);
  if (!canonical) add("missing canonical");
  else if (normal(canonical) !== normal(url)) add("canonical points to another URL", canonical);
  if (!/application\/ld\+json/i.test(html)) add("no structured data");
  return { url, status, title: title || null, issues };
}

const normal = (u) => { try { const x = new URL(u); return (x.host.replace(/^www\./, "") + x.pathname.replace(/\/index\.html$/, "/")).toLowerCase(); } catch { return u; } };

export async function auditUrl(url, { config, fetchImpl = fetch }) {
  try {
    const res = await fetchImpl(url, { redirect: "follow", signal: AbortSignal.timeout(config.fetchTimeoutMs), headers: { "user-agent": UA } });
    const html = res.ok ? await res.text() : "";
    const out = auditHtml(url, html, { status: res.status, headers: { "x-robots-tag": res.headers.get("x-robots-tag") }, config });
    if (res.redirected && normal(res.url) !== normal(url)) out.issues.push({ type: "sitemap URL redirects", detail: res.url });
    return out;
  } catch (e) {
    return { url, status: 0, title: null, issues: [{ type: "fetch failed", detail: e.name === "TimeoutError" ? "timeout" : e.message }] };
  }
}
