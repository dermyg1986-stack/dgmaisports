// Fetch a page and find links pointing at the target domain.
export function findLinks(html, targetDomain) {
  const out = [];
  const re = /<a\b[^>]*>/gi;
  let m;
  while ((m = re.exec(html))) {
    const tag = m[0];
    const href = (tag.match(/href\s*=\s*["']([^"']+)["']/i) || [])[1];
    if (!href) continue;
    let host;
    try { host = new URL(href, "https://x.invalid").hostname.toLowerCase(); } catch { continue; }
    if (host !== targetDomain && !host.endsWith("." + targetDomain)) continue;
    const rel = ((tag.match(/rel\s*=\s*["']([^"']+)["']/i) || [])[1] || "").toLowerCase();
    const type = /sponsored/.test(rel) ? "sponsored" : /ugc/.test(rel) ? "ugc" : /nofollow/.test(rel) ? "nofollow" : "follow";
    out.push({ href, type });
  }
  return out;
}

export async function checkUrl(url, targetDomain) {
  try {
    const res = await fetch(url, {
      redirect: "follow",
      signal: AbortSignal.timeout(20000),
      headers: { "user-agent": "Mozilla/5.0 (compatible; backlink-checker/1.0)" },
    });
    if (!res.ok) return { error: `HTTP ${res.status}` };
    const html = await res.text();
    return { links: findLinks(html, targetDomain), robotsNoindex: /<meta[^>]+name=["']robots["'][^>]+noindex/i.test(html) };
  } catch (e) {
    return { error: e.name === "TimeoutError" ? "timeout" : e.message };
  }
}
