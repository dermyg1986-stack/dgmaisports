// Settings for the free DrillPitch SEO autopilot. No paid APIs are used.
export default {
  site: "https://www.drillpitch.com",
  sitemap: "https://www.drillpitch.com/sitemap.xml",
  // IndexNow key: the file https://www.drillpitch.com/<key>.txt already exists on the live site.
  indexNowKey: "d8f4a2b1c3e5f6a7b9c0d1e2f3a4b5c6",
  maxIndexNowPerRun: 1000,
  auditPagesPerRun: 60, // the whole sitemap gets re-checked roughly every (pages / 60) days
  auditConcurrency: 8,
  fetchTimeoutMs: 8000,
  timeBudgetMs: 22000, // Netlify scheduled functions stop at 30s
  title: { max: 65 },
  description: { min: 70, max: 160 },
};
