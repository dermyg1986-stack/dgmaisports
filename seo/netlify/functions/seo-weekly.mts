// Scheduled trigger: Mondays 06:37 UTC (06:37 GMT in winter, 07:37 BST in summer).
// Scheduled functions are capped at 30s, so this only kicks off the background run.
import type { Config, Context } from "@netlify/functions";

export default async (req: Request, context: Context) => {
  const base = context.site?.url || Netlify.env.get("URL");
  const res = await fetch(`${base}/run`, {
    method: "POST",
    headers: { "x-seo-secret": Netlify.env.get("SEO_RUN_SECRET") ?? "" },
  });
  console.log(`seo-weekly: triggered background run → HTTP ${res.status}`);
};

export const config: Config = { schedule: "37 6 * * 1" };
