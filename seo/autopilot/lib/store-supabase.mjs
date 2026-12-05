// Supabase store: tables created by the seo_autopilot_tables migration.
// Needs SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (server-side only, never in a browser).
import { createClient } from "@supabase/supabase-js";
import { defaultContext, seedProspects } from "./context-defaults.mjs";

const COLS = ["domain", "date_found", "target_url", "tactic", "dr", "relevance", "score", "contact", "status",
  "pitch_sent", "follow_up_sent", "live_link_url", "notes"];
const toRow = (o) => Object.fromEntries(COLS.map((c) => [c, o[c] === "" || o[c] === undefined ? null : o[c]]));
const toObj = (r) => Object.fromEntries(COLS.map((c) => [c, r[c] == null ? "" : String(r[c])]));

export function supabaseStore({ url, serviceKey, dry = false, log = console.log }) {
  if (!url || !serviceKey) throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required");
  const db = createClient(url, serviceKey, { auth: { persistSession: false } });
  const must = ({ data, error }) => { if (error) throw new Error(`Supabase: ${error.message}`); return data; };
  const guard = (what) => dry && (log(`[dry-run] would write ${what}`), true);

  return {
    name: "supabase",
    async getContext() {
      const rows = must(await db.from("seo_context").select("key, body"));
      const ctx = { ...defaultContext, ...Object.fromEntries(rows.map((r) => [r.key, r.body])) };
      const missing = Object.keys(defaultContext).filter((k) => !rows.some((r) => r.key === k));
      if (missing.length && !guard("seo_context seed")) {
        must(await db.from("seo_context").upsert(missing.map((key) => ({ key, body: defaultContext[key] }))));
      }
      return ctx;
    },
    async getPrevSnapshot(today) {
      const rows = must(await db.from("seo_snapshots").select("data").lt("run_date", today).order("run_date", { ascending: false }).limit(1));
      return rows[0]?.data ?? null;
    },
    async getProspects() {
      let rows = must(await db.from("seo_prospects").select("*"));
      if (!rows.length && !guard("seo_prospects seed")) {
        must(await db.from("seo_prospects").upsert(seedProspects.map(toRow)));
        rows = must(await db.from("seo_prospects").select("*"));
      }
      return rows.map(toObj);
    },
    async saveProspects(rows) {
      if (guard(`seo_prospects (${rows.length} rows)`)) return;
      for (let i = 0; i < rows.length; i += 500) {
        must(await db.from("seo_prospects").upsert(rows.slice(i, i + 500).map((r) => ({ ...toRow(r), updated_at: new Date().toISOString() }))));
      }
    },
    async saveDraft(d) {
      if (!guard(`seo_drafts ${d.domain}`)) must(await db.from("seo_drafts").insert(d));
      return "seo_drafts";
    },
    async getBriefSlugs() {
      return new Set(must(await db.from("seo_briefs").select("slug")).map((r) => r.slug));
    },
    async saveBrief(b) {
      if (!guard(`seo_briefs ${b.slug}`)) must(await db.from("seo_briefs").upsert(b));
      return `seo_briefs → ${b.slug}`;
    },
    async saveSnapshot(s) {
      if (!guard("seo_snapshots")) must(await db.from("seo_snapshots").upsert({ run_date: s.date, data: s }));
    },
    async saveReport(date, markdown) {
      if (!guard("seo_reports")) must(await db.from("seo_reports").upsert({ run_date: date, markdown }));
    },
    async businessMetrics(since, until) {
      return must(await db.rpc("seo_business_metrics", { since, until }));
    },
    draftsLocation: () => "Supabase → table `seo_drafts`",
  };
}
