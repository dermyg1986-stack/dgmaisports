# drillpitch.com SEO fixes (2026-12-05)

Made against the uploaded site source `dp-fix-full-v882.zip`. Nothing has been deployed.

- `drillpitch-seo-fixes-changed-files.zip`: only the 433 changed files; unzip over the site folder and deploy.
- `changed-files.txt`: the list.
- The full site zip with fixes is not kept in git (16 MB).

## What changed

| Fix | Pages |
|---|---|
| Product titles cut off with "..." (also lost the age group → duplicates) replaced with the full product name | 351 `/p/` pages |
| Product descriptions cut off mid-word rebuilt from `products.json` with the age group first | 351 |
| `product.html?slug=…` canonical now points to the static `/p/<slug>.html` page (stops ~780 thin duplicates) | product.html |
| Other titles cut off with "..." rewritten (incl. coach.html, articles.html, 4v4 drills) | 24 |
| Meta descriptions cut off with "..." ended at the last full sentence | 62 |
| Click-through rewrites for pages ranking top 10 with ~0 clicks (Search Console) | shop, tactics-shop, formation-builder |
| 117 broken internal links → 301 to the nearest real page | `_redirects` |
| Sitemap: removed 3 noindex pages, added 4 missing, `<lastmod>` = today on changed pages | sitemap.xml |
| Every file was served `no-store`; images/covers now cached 7 days, HTML still always fresh | `_headers` |

## Still needs a human

- `tactics.html` and `director.html` contain a second copy of the whole page pasted inside the first (two `<title>`s, two
  H1s). Remove the duplicate block.
- `account.html`, `menu.html`, `reader.html`: no meta description (or noindex them and drop them from the sitemap).
- `article-football-warm-up-guide.html` gets ~60 queries at positions 50–70: it needs a stronger, longer guide.
