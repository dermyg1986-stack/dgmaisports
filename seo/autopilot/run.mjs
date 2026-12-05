#!/usr/bin/env node
// DrillPitch SEO autopilot: local CLI. In production it runs as a Netlify scheduled function (seo/netlify/functions).
//
//   node seo/autopilot/run.mjs                    files store (repo CSV/markdown)
//   node seo/autopilot/run.mjs --store=supabase   same tables the Netlify job uses
//   --dry-run   fetch and print, write nothing
//   --no-ai     skip Claude (no pitches/briefs)
//
// Env: AHREFS_API_KEY; ANTHROPIC_API_KEY (optional); SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY for --store=supabase.
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Ahrefs } from "./lib/ahrefs.mjs";
import { runAutopilot } from "./lib/engine.mjs";
import { fileStore } from "./lib/store-files.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const seoDir = path.resolve(here, "..");
const argv = process.argv.slice(2);
const dry = argv.includes("--dry-run");
const storeName = (argv.find((a) => a.startsWith("--store=")) || "--store=files").split("=")[1];
const log = (...a) => console.log("•", ...a);

const { default: config } = await import("./config.mjs");
const store = storeName === "supabase"
  ? (await import("./lib/store-supabase.mjs")).supabaseStore({ url: process.env.SUPABASE_URL, serviceKey: process.env.SUPABASE_SERVICE_ROLE_KEY, dry, log })
  : fileStore(seoDir, { dry, log });
const ai = argv.includes("--no-ai") || !(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN)
  ? null : await import("./lib/claude.mjs");

const { report } = await runAutopilot({
  config, store, ai, log,
  ahrefs: new Ahrefs({ unitBudget: config.limits.maxAhrefsUnitsPerRun }),
  today: process.env.RUN_DATE || undefined,
  checkLinks: !dry,
});
console.log("\n" + report);
