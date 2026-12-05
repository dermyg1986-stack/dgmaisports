// Renders 1080x1350 branded images for each post in a social calendar JSON.
// Usage: node autopilot/plantai/render_social_images.js [--force]   (all social/*.json calendars; existing images kept)
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const SITE = path.resolve(__dirname, '../../plantai');
const OUT = path.join(SITE, 'social-img');
const force = process.argv.includes('--force');
const posts = [];
for (const f of fs.readdirSync(path.join(__dirname, 'social')).filter(f => f.endsWith('.json') && f !== 'posted.json')) {
  try { const d = JSON.parse(fs.readFileSync(path.join(__dirname, 'social', f), 'utf8')); if (Array.isArray(d.posts)) posts.push(...d.posts.filter(p => p.date && p.headline)); } catch (e) {}
}
const photo = 'data:image/jpeg;base64,' + fs.readFileSync(path.join(SITE, 'assets/excavator-earthworks.jpg')).toString('base64');
const logo = 'data:image/png;base64,' + fs.readFileSync(path.join(SITE, 'pai-logo.png')).toString('base64');
const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const page = (p, i) => `<!doctype html><html><head><style>
*{margin:0;padding:0;box-sizing:border-box}
body{width:1080px;height:1350px;font-family:Inter,'Helvetica Neue',Arial,sans-serif;color:#fff;overflow:hidden;
 background:#0a0d10}
.bg{position:absolute;inset:0;background:url(${photo}) center/cover;filter:grayscale(.35) brightness(.42);background-position:${['center','30% center','70% center'][i % 3]};}
.shade{position:absolute;inset:0;background:linear-gradient(180deg,rgba(10,13,16,.55) 0%,rgba(10,13,16,.25) 35%,rgba(10,13,16,.92) 70%,#0a0d10 100%)}
.bar{position:absolute;left:0;top:0;width:18px;height:100%;background:#e8293b}
.top{position:absolute;top:70px;left:90px;right:90px;display:flex;align-items:center;justify-content:space-between}
.brand{font-size:44px;font-weight:900;letter-spacing:-.02em}.brand span{color:#e8293b}
.tag{font-size:22px;font-weight:700;color:#cfd3d8;letter-spacing:.08em}
.main{position:absolute;left:90px;right:90px;bottom:250px}
.eyebrow{display:inline-block;background:#e8293b;color:#fff;font-weight:800;font-size:26px;letter-spacing:.12em;padding:12px 22px;border-radius:8px;margin-bottom:34px}
h1{font-size:${p.headline.length > 42 ? 82 : 96}px;line-height:1.02;font-weight:900;letter-spacing:-.03em;margin-bottom:34px}
.sub{font-size:36px;line-height:1.35;color:#d7dbe0;font-weight:500;max-width:880px}
.foot{position:absolute;left:90px;right:90px;bottom:90px;display:flex;justify-content:space-between;align-items:center;border-top:2px solid rgba(255,255,255,.14);padding-top:34px}
.url{font-size:34px;font-weight:800}.cta{font-size:28px;font-weight:700;background:#fff;color:#0a0d10;padding:16px 28px;border-radius:12px}
</style></head><body><div class="bg"></div><div class="shade"></div><div class="bar"></div>
<div class="top"><div class="brand">P<span>AI</span></div><div class="tag">PLANT ADVANCED INTELLIGENCE</div></div>
<div class="main"><div class="eyebrow">${esc(p.eyebrow)}</div><h1>${esc(p.headline)}</h1><div class="sub">${esc(p.sub)}</div></div>
<div class="foot"><div class="url">plantai.uk</div><div class="cta">7-day free trial →</div></div>
</body></html>`;
(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const b = await chromium.launch();
  const pg = await b.newPage({ viewport: { width: 1080, height: 1350 }, deviceScaleFactor: 1 });
  let n = 0;
  for (const [i, p] of posts.entries()) {
    const out = path.join(OUT, `${p.date}.jpg`);
    if (!force && fs.existsSync(out)) continue;
    n++;
    await pg.setContent(page(p, i), { waitUntil: 'load' });
    await pg.screenshot({ path: out, type: 'jpeg', quality: 86 });
  }
  await b.close();
  console.log(`rendered ${n} new images (${posts.length} scheduled) to ${OUT}`);
})();
