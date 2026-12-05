// Reads a sitemap (or sitemap index) into [{ url, lastmod }].
export async function readSitemap(url, { fetchImpl = fetch, timeoutMs = 10000, depth = 0 } = {}) {
  const res = await fetchImpl(url, { signal: AbortSignal.timeout(timeoutMs), headers: { "user-agent": UA } });
  if (!res.ok) throw new Error(`sitemap ${url}: HTTP ${res.status}`);
  const xml = await res.text();
  const blocks = (tag) => [...xml.matchAll(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, "g"))].map((m) => m[1]);
  const field = (b, f) => (b.match(new RegExp(`<${f}>\\s*([^<]+?)\\s*</${f}>`)) || [])[1];
  if (/<sitemapindex/i.test(xml) && depth < 2) {
    const out = [];
    for (const b of blocks("sitemap")) out.push(...await readSitemap(field(b, "loc"), { fetchImpl, timeoutMs, depth: depth + 1 }));
    return out;
  }
  return blocks("url").map((b) => ({ url: field(b, "loc"), lastmod: field(b, "lastmod") || null })).filter((u) => u.url);
}
export const UA = "Mozilla/5.0 (compatible; DrillPitchSEOAutopilot/1.0; +https://www.drillpitch.com)";
