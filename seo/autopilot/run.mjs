#!/usr/bin/env node
// Run the free SEO autopilot locally.
//   node autopilot/run.mjs --dry-run           fetch + audit, print the report, save nothing, no IndexNow
//   node autopilot/run.mjs                     full run, saved to Supabase (needs SUPABASE_URL, SUPABASE_ANON_KEY, SEO_AUTOPILOT_SECRET)
// SITE=http://localhost:8080 overrides the site (for testing against a local copy).
import base from "./config.mjs";
import { runAutopilot } from "./lib/autopilot.mjs";
import { supabaseDb, memoryDb } from "./lib/db.mjs";

const dry = process.argv.includes("--dry-run");
const site = process.env.SITE;
const config = site ? { ...base, site, sitemap: `${site}/sitemap.xml` } : base;
const db = dry ? memoryDb() : supabaseDb({ url: process.env.SUPABASE_URL, anonKey: process.env.SUPABASE_ANON_KEY, secret: process.env.SEO_AUTOPILOT_SECRET });
const { report } = await runAutopilot({ config, db, indexNow: !dry, log: (...a) => console.log("•", ...a) });
console.log("\n" + report);
