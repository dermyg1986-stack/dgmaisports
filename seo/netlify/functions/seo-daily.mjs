// Free SEO autopilot for drillpitch.com: runs every day at 06:37 UTC.
// Run it now from Netlify: Logs & metrics -> Functions -> seo-daily -> "Run now".
import settings from "../../autopilot/config.mjs";
import { runAutopilot } from "../../autopilot/lib/autopilot.mjs";
import { supabaseDb } from "../../autopilot/lib/db.mjs";

export default async () => {
  const db = supabaseDb({
    url: Netlify.env.get("SUPABASE_URL"),
    anonKey: Netlify.env.get("SUPABASE_ANON_KEY"),
    secret: Netlify.env.get("SEO_AUTOPILOT_SECRET"),
  });
  const { snapshot } = await runAutopilot({ config: settings, db, log: (...a) => console.log("[seo]", ...a) });
  console.log("[seo] done", JSON.stringify({ indexnow: snapshot.indexnow, audited: snapshot.audited, issues: snapshot.issueCounts }));
};

export const config = { schedule: "37 6 * * *" };
