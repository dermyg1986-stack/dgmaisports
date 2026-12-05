// File-based store: the CSV tracker plus markdown/JSON files in the repo (local CLI use).
import { readFile, writeFile, mkdir, readdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { csvToObjects, objectsToCsv } from "./csv.mjs";

export function fileStore(seoDir, { dry = false, log = console.log } = {}) {
  const P = {
    tracker: process.env.TRACKER || path.join(seoDir, "backlinks/tracker.csv"),
    snapshots: path.join(seoDir, "data/snapshots"),
    reports: path.join(seoDir, "reports"),
    briefs: path.join(seoDir, "content-briefs"),
    drafts: path.join(seoDir, "backlinks/drafts"),
  };
  let header;
  const write = async (file, content) => {
    if (dry) return log(`[dry-run] would write ${path.relative(seoDir, file)}`);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, content);
  };
  return {
    name: "files",
    async getContext() {
      const r = (f) => readFile(path.join(seoDir, f), "utf8");
      return { profile: await r("backlinks/site-profile.md"), templates: await r("backlinks/outreach-templates.md"), playbook: await r("backlinks/playbook.md") };
    },
    async getPrevSnapshot(today) {
      if (!existsSync(P.snapshots)) return null;
      const f = (await readdir(P.snapshots)).filter((x) => x.endsWith(".json") && x.slice(0, 10) < today).sort().at(-1);
      return f ? JSON.parse(await readFile(path.join(P.snapshots, f), "utf8")) : null;
    },
    async getProspects() {
      const t = csvToObjects(await readFile(P.tracker, "utf8"));
      header = t.header;
      return t.rows;
    },
    async saveProspects(rows) { await write(P.tracker, objectsToCsv(header, rows)); },
    async saveDraft(d) {
      const slug = d.domain.replace(/[^a-z0-9]+/gi, "-");
      await write(path.join(P.drafts, d.run_date, `${slug}.md`), `To: (find contact on ${d.domain})\nSubject: ${d.subject}\n\n${d.body}\n\n<!-- asset: ${d.asset_url} -->\n`);
      return `backlinks/drafts/${d.run_date}/`;
    },
    async getBriefSlugs() {
      return new Set(existsSync(P.briefs) ? (await readdir(P.briefs)).map((f) => f.slice(11).replace(/\.md$/, "")) : []);
    },
    async saveBrief(b) {
      await write(path.join(P.briefs, `${b.run_date}-${b.slug}.md`), `<!-- why: ${b.why} -->\n${b.markdown}\n`);
      return `content-briefs/${b.run_date}-${b.slug}.md`;
    },
    async saveSnapshot(s) { await write(path.join(P.snapshots, `${s.date}.json`), JSON.stringify(s, null, 2)); },
    async saveReport(date, md) { await write(path.join(P.reports, `${date}.md`), md); },
    async businessMetrics() { return null; },
    draftsLocation: (date) => `seo/backlinks/drafts/${date}/`,
  };
}
