# plantai.uk: full site audit (5 December 2026)

Audited live (www.plantai.uk, deploy PAI-Deploy-69) and the matching source
zip. Mobile tests run on an emulated iPhone 13 (390×844).

Status key: **FIXED** = fixed in this branch, **AUTO** = now handled by the
daily autopilot, **OWNER** = needs an action from you.

## 1. Mobile: why viewers said "there's a lot in the package"

| # | Finding | Evidence | Status |
|---|---------|----------|--------|
| M1 | The homepage is **68 phone screens long** (57,571px). | Measured with Playwright | FIXED: long sections fold behind "Show more" on phones; content stays in the HTML for Google and AI engines |
| M2 | The "See PAI in action" section was **never closed** in the HTML, so ROI calculator, pricing, trust, FAQ, brochure and contact were all nested inside it (one 12,054px section). The demo video itself was missing. | `index.html` line 2910 | FIXED: section closed, video restored as a light click-to-play embed (YouTube `lf3fkgrjEf8`, already in your schema) |
| M3 | Every homepage visit **downloaded the whole 880 KB dashboard app**, plus login, in the background. The homepage registered the app's service worker, which pre-caches `/dashboard.html`. | Cache Storage after visit: `/dashboard.html`, `/login.html`, ... | FIXED: service worker only registers inside the app (dashboard/login), not on marketing pages |
| M4 | A full-screen logo **splash covers the page for 2.8s** on the first visit of each session. | `pai-splash.js` | FIXED: removed from marketing pages |
| M5 | The homepage and Ireland page **scroll sideways** (635px wide on a 390px screen). The cause is the fleet KPI table. | `.kps-fleet table` | FIXED: the table scrolls inside its own box |
| M6 | 16 form inputs under 16px, so iPhone zooms in when you tap them. | calculators, ROI, chat | FIXED: 16px on phones |
| M7 | A 153 KB photo was embedded as base64 inside the homepage and Ireland HTML, so it could never be cached or lazy-loaded. | `data:image/jpeg;base64` | FIXED: moved to `/assets/` as a lazy-loaded file |
| M8 | The hero photo was served as a 283 KB JPEG while a 217 KB WebP already existed. | `cat-336f-hero.jpg` | FIXED: `<picture>` serves the WebP |
| M9 | The blog and posts have no nav links on phones (hidden under 600px). | blog CSS | FIXED: compact nav stays visible |

## 2. Technical SEO

| # | Finding | Status |
|---|---------|--------|
| S1 | **Blog posts canonicalise to `.html` URLs while the sitemap lists clean URLs.** Both versions return 200, so Google sees two copies of every post. | FIXED: clean canonical everywhere + 301 from `.html` |
| S2 | `/ireland` and `/ireland.html` both return 200. The canonical, hreflang and sitemap use `.html` while the rest of the site uses clean URLs. | FIXED: `/ireland` canonical, 301 from `.html`, hreflang updated |
| S3 | **Sitemap lists `/cis-plant-hire.html`, which is a 404.** | FIXED |
| S4 | `/plant-hire-rates` (a live, indexable money page) is **missing from the sitemap**. | FIXED |
| S5 | `/index.html` and `/blog/index.html` return 200 as duplicates of `/` and `/blog/`. | FIXED: 301 |
| S6 | The 404 page has `canonical → /404.html`. | FIXED: removed |
| S7 | `.well-known/ai-plugin.json` points to `/openapi.json`, which is a 404. The ChatGPT plugin manifest format is retired. | FIXED: removed |
| S8 | Blog titles of 64–82 characters get truncated in Google. | FIXED: shortened to 60 or fewer |
| S9 | Sitemaps were hand-edited, so `lastmod` dates drift. | AUTO: regenerated on every build |
| S10 | Marketing HTML is sent with `Cache-Control: no-store`, which disables the back/forward cache. Every "back" tap on a phone reloads the page. | FIXED: `max-age=0, must-revalidate` for marketing pages; app pages stay `no-store` |
| S12 | **Security:** server-side function source was publicly downloadable (e.g. `/netlify/functions/admin-auth.js`, which reveals the admin email and login flow), plus `package.json` and deploy ID files, because Netlify publishes the whole folder. No secrets were in the code. | FIXED: forced 404 for those paths. OWNER: consider rate-limiting the admin login |
| S11 | The HTML structure is broken on the Ireland page (stray `</div>` in the contact block) and the homepage (contact block). | FIXED |

## 3. GEO / AEO / AI visibility

Already strong: llms.txt, llms-full.txt, robots.txt naming 67 AI crawlers,
rich JSON-LD (Organization, SoftwareApplication, FAQPage, HowTo, Video,
BreadcrumbList), direct-answer blocks and named author on posts, and IndexNow on
deploy.

| # | Gap | Status |
|---|-----|--------|
| G1 | Only **5 blog posts, all published the same day**. AI engines and Google reward a steady stream of fresh, specific answers. | AUTO: one new post every day |
| G2 | No RSS/Atom feed, which many AI and news crawlers use for discovery. | FIXED: `/blog/feed.xml`, rebuilt on every post |
| G3 | llms.txt doesn't list blog articles, so AI engines miss your answer content. | AUTO: blog section regenerated daily |
| G4 | No `speakable` or `dateModified` maintenance on posts. | AUTO: set on every new post |
| G5 | No check that each deploy is healthy (broken links, canonicals, sitemap 200s, mobile overflow). | AUTO: `seo_check.py` blocks a bad deploy |

## 4. Needs you (OWNER)

1. **GitHub secrets** (repo → Settings → Secrets → Actions): `ANTHROPIC_API_KEY`,
   `NETLIFY_AUTH_TOKEN` and `NETLIFY_SITE_ID_PLANTAI`. Optional:
   `SOCIAL_WEBHOOK_URL`, which sends each day's social posts to Buffer, Make or
   Zapier for auto-posting.
2. **Merge this branch to `main`**: GitHub only runs scheduled workflows from
   the default branch.
3. Google Search Console: resubmit `sitemap.xml` + `sitemap-blog.xml` after
   go-live, then use "Validate fix" on the duplicate-URL report.
