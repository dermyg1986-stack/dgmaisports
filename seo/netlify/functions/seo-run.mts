// Background function: runs the full weekly SEO autopilot (up to 15 minutes).
// Triggered by seo-weekly (scheduled) or manually: POST /run with header x-seo-secret.
import type { Config } from "@netlify/functions";
import settings from "../../autopilot/config.mjs";
import { Ahrefs } from "../../autopilot/lib/ahrefs.mjs";
import { runAutopilot } from "../../autopilot/lib/engine.mjs";
import { supabaseStore } from "../../autopilot/lib/store-supabase.mjs";

export default async (req: Request) => {
  const secret = Netlify.env.get("SEO_RUN_SECRET");
  const given = req.headers.get("x-seo-secret") ?? new URL(req.url).searchParams.get("key");
  if (!secret || given !== secret) {
    console.warn("seo-run: rejected request without a valid secret");
    return;
  }

  // The SDKs read these from process.env.
  for (const k of ["ANTHROPIC_API_KEY", "AHREFS_API_KEY"]) {
    const v = Netlify.env.get(k);
    if (v) process.env[k] = v;
  }
  const hasClaude = Boolean(Netlify.env.get("ANTHROPIC_API_KEY"));

  const store = supabaseStore({
    url: Netlify.env.get("SUPABASE_URL"),
    serviceKey: Netlify.env.get("SUPABASE_SERVICE_ROLE_KEY"),
  });
  const { snap } = await runAutopilot({
    config: settings,
    store,
    ahrefs: new Ahrefs({ apiKey: Netlify.env.get("AHREFS_API_KEY"), unitBudget: settings.limits.maxAhrefsUnitsPerRun }),
    ai: hasClaude ? await import("../../autopilot/lib/claude.mjs") : null,
    log: (...a: unknown[]) => console.log("[seo]", ...a),
  });
  console.log(`[seo] done: DR ${snap.dr[settings.target]}, ${snap.prospectsAdded} prospects, ${snap.pitchesDrafted} drafts, ${snap.briefs.length} briefs`);
};

export const config: Config = { background: true, path: "/run", method: "POST" };
