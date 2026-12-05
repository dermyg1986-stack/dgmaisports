// Minimal Ahrefs API v3 client. Docs: https://docs.ahrefs.com/api
// Auth: AHREFS_API_KEY (Bearer). Paid endpoints throw PlanError on the free plan,
// so callers can degrade gracefully instead of crashing the weekly run.

const BASE = (process.env.AHREFS_BASE_URL || "https://api.ahrefs.com/v3").replace(/\/$/, "");

export class PlanError extends Error {}

export class Ahrefs {
  constructor({ apiKey = process.env.AHREFS_API_KEY, unitBudget = Infinity } = {}) {
    if (!apiKey) throw new Error("AHREFS_API_KEY is not set");
    this.apiKey = apiKey;
    this.unitBudget = unitBudget;
    this.unitsUsed = 0;
    this.unavailable = new Set(); // endpoints refused by plan this run
  }

  async #request(path, { query, body, estUnits = 0 } = {}) {
    if (this.unitsUsed + estUnits > this.unitBudget) {
      throw new Error(`Ahrefs unit budget would be exceeded (${this.unitsUsed}+${estUnits} > ${this.unitBudget})`);
    }
    const url = new URL(BASE + path);
    for (const [k, v] of Object.entries(query || {})) {
      if (v === undefined || v === null) continue;
      url.searchParams.set(k, Array.isArray(v) ? v.join(",") : typeof v === "object" ? JSON.stringify(v) : String(v));
    }
    const res = await fetch(url, {
      method: body ? "POST" : "GET",
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        Accept: "application/json",
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(120_000),
    });
    const text = await res.text();
    let json;
    try { json = JSON.parse(text); } catch { json = { raw: text }; }
    if (!res.ok) {
      const msg = json?.error || text.slice(0, 200);
      if ([400, 402, 403].includes(res.status) && /plan|subscription|upgrade|units/i.test(String(msg))) {
        this.unavailable.add(path);
        throw new PlanError(`${path}: ${msg}`);
      }
      throw new Error(`Ahrefs ${res.status} ${path}: ${msg}`);
    }
    const cost = Number(res.headers.get("x-api-units-cost-total-actual") ?? res.headers.get("x-api-units-cost-total") ?? estUnits);
    this.unitsUsed += Number.isFinite(cost) ? cost : estUnits;
    return json;
  }

  /** Run a paid call; return null (and remember why) if the plan refuses it. */
  async optional(fn) {
    try { return await fn(); }
    catch (e) { if (e instanceof PlanError) return null; throw e; }
  }

  // ---- Free ----
  subscription() { return this.#request("/subscription-info/limits-and-usage"); }

  /** Free on every plan: Domain Rating for up to 1000 domains. */
  async domainRatingFree(targets) {
    const r = await this.#request("/public/domain-rating-free", { body: { targets } });
    return Object.fromEntries((r.domain_rating?.targets || []).map((t) => [t.target.replace(/\/$/, ""), t.domain_rating]));
  }

  // ---- Paid (Lite+) ----
  backlinksStats(target, date) {
    return this.#request("/site-explorer/backlinks-stats", { query: { target, date, mode: "subdomains" }, estUnits: 50 });
  }

  refdomains(target, { limit = 200, minDR = 0 } = {}) {
    const where = { and: [{ field: "is_spam", is: ["eq", false] }, { field: "domain_rating", is: ["gte", minDR] }] };
    return this.#request("/site-explorer/refdomains", {
      query: {
        target, mode: "subdomains", history: "live", limit,
        select: ["domain", "domain_rating", "traffic_domain", "first_seen", "is_spam"],
        order_by: "domain_rating:desc", where,
      },
      estUnits: Math.max(50, limit * 13),
    });
  }

  organicCompetitors(target, country, date, limit = 10) {
    return this.#request("/site-explorer/organic-competitors", {
      query: { target, country, date, limit, mode: "subdomains",
        select: ["competitor_domain", "domain_rating", "keywords_common", "traffic"], order_by: "keywords_common:desc" },
      estUnits: Math.max(50, limit * 13),
    });
  }

  organicKeywords(target, country, date, limit = 200) {
    return this.#request("/site-explorer/organic-keywords", {
      query: { target, country, date, limit, mode: "subdomains",
        select: ["keyword", "best_position", "best_position_url", "volume", "sum_traffic", "keyword_difficulty"],
        order_by: "volume:desc" },
      estUnits: Math.max(50, limit * 33),
    });
  }

  brokenBacklinks(target, limit = 100) {
    return this.#request("/site-explorer/broken-backlinks", {
      query: { target, mode: "subdomains", limit, aggregation: "1_per_domain",
        select: ["url_from", "url_to", "anchor", "domain_rating_source", "title"],
        order_by: "domain_rating_source:desc",
        where: { field: "is_spam", is: ["eq", false] } },
      estUnits: Math.max(50, limit * 5),
    });
  }

  /** Keyword ideas filtered to ones a low-DR site can actually win. */
  winnableKeywords(seeds, country, { limit = 300, maxDifficulty = 25, minVolume = 50, weakestTop10DRMax = 30 } = {}) {
    return this.#request("/keywords-explorer/matching-terms", {
      query: {
        keywords: seeds, country, limit,
        select: ["keyword", "volume", "difficulty", "traffic_potential", "parent_topic", "cpc"],
        where: { and: [
          { field: "difficulty", is: ["lte", maxDifficulty] },
          { field: "volume", is: ["gte", minVolume] },
          { field: "serp_domain_rating_top10_min", is: ["lte", weakestTop10DRMax] },
        ] },
        order_by: "traffic_potential:desc",
      },
      estUnits: Math.max(50, limit * 33),
    });
  }
}
