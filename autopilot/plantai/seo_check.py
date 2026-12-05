#!/usr/bin/env python3
"""SEO / AEO / GEO gate for plantai.uk. Exits 1 on any error so a bad build never deploys.

  python3 autopilot/plantai/seo_check.py          static checks on the files
  python3 autopilot/plantai/seo_check.py --live   also fetch the live site as AI + search crawlers
"""
import json
import re
import sys
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
SITE_DIR = HERE.parent.parent / "plantai"
CFG = json.loads((HERE / "config.json").read_text(encoding="utf-8"))
SITE = CFG["site"]
errors, warnings = [], []


def err(f, m):
    errors.append(f"{f}: {m}")


def warn(f, m):
    warnings.append(f"{f}: {m}")


def public_pages():
    files = [SITE_DIR / p["file"] for p in CFG["pages"]]
    files += [f for f in (SITE_DIR / "blog").glob("*.html")]
    return [f for f in files if f.exists()]


def expected_url(f):
    rel = f.relative_to(SITE_DIR).as_posix()
    if rel == "index.html":
        return SITE + "/"
    if rel == "blog/index.html":
        return SITE + "/blog/"
    return SITE + "/" + rel[:-5]


def redirect_sources():
    import tomllib
    toml = tomllib.loads((SITE_DIR / "netlify.toml").read_text(encoding="utf-8"))
    srcs = {r["from"] for r in toml.get("redirects", []) if r.get("status", 301) != 404}
    red = SITE_DIR / "_redirects"
    if red.exists():
        srcs |= {l.split()[0] for l in red.read_text().splitlines() if l.strip() and not l.startswith("#")}
    return srcs


REDIRECTS = redirect_sources()


def path_exists(path):
    path = path.split("#")[0].split("?")[0]
    if path in ("", "/") or path in REDIRECTS:
        return True
    p = path.lstrip("/")
    cands = [p, p + ".html", p.rstrip("/") + "/index.html"]
    return any((SITE_DIR / c).is_file() for c in cands) or path.startswith(("/.netlify/", "/app"))


def check_page(f):
    h = f.read_text(encoding="utf-8")
    name = f.relative_to(SITE_DIR).as_posix()
    t = re.search(r"<title>(.*?)</title>", h, re.S)
    if not t:
        err(name, "missing <title>")
    elif len(t.group(1).strip()) > 65:
        warn(name, f"title {len(t.group(1).strip())} chars (aim <= 60)")
    d = re.search(r'<meta name="description" content="([^"]*)"', h)
    if not d:
        err(name, "missing meta description")
    elif not 70 <= len(d.group(1)) <= 170:
        warn(name, f"description {len(d.group(1))} chars (aim 120-160)")
    c = re.findall(r'<link rel="canonical" href="([^"]*)"', h)
    if len(c) != 1:
        err(name, f"{len(c)} canonical tags")
    elif c[0].endswith(".html"):
        err(name, f"canonical ends in .html: {c[0]}")
    elif c[0] != expected_url(f):
        err(name, f"canonical {c[0]} != {expected_url(f)}")
    if len(re.findall(r"<h1[\s>]", h)) != 1:
        err(name, f"{len(re.findall(r'<h1[\\s>]', h))} <h1> tags")
    if 'name="viewport"' not in h:
        err(name, "no viewport meta (mobile)")
    for m in re.finditer(r'<script type="application/ld\+json">(.*?)</script>', h, re.S):
        try:
            json.loads(m.group(1))
        except ValueError as e:
            err(name, f"JSON-LD does not parse: {e}")
    if re.search(r"data:image/[a-z]+;base64,[A-Za-z0-9+/]{20000}", h):
        err(name, "large base64 image inline (mobile weight)")
    for href in re.findall(r'href="(/[^"]*)"', h):
        if not path_exists(href):
            err(name, f"broken internal link {href}")
    if len(h.encode()) > 600_000:
        warn(name, f"HTML is {len(h.encode()) // 1024} KB")


def check_site_files():
    robots = (SITE_DIR / "robots.txt").read_text(encoding="utf-8")
    for bot in ("GPTBot", "OAI-SearchBot", "ClaudeBot", "PerplexityBot", "Google-Extended", "Googlebot", "Bingbot"):
        if f"User-agent: {bot}" not in robots:
            err("robots.txt", f"{bot} not named")
    if re.search(r"^Disallow: /\s*$", robots, re.M):
        err("robots.txt", "a group disallows the whole site")
    for sm in ("sitemap.xml", "sitemap-blog.xml"):
        x = (SITE_DIR / sm).read_text(encoding="utf-8")
        for loc in re.findall(r"<loc>(.*?)</loc>", x):
            if not loc.startswith(SITE):
                err(sm, f"foreign URL {loc}")
            elif loc.endswith(".html"):
                err(sm, f".html URL {loc}")
            elif not path_exists(loc[len(SITE):]):
                err(sm, f"no file for {loc}")
    for f in ("llms.txt", "llms-full.txt", "blog/feed.xml", "indexnow-key.txt"):
        if not (SITE_DIR / f).exists():
            err(f, "missing")


UA = {
    "GPTBot": "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; GPTBot/1.2; +https://openai.com/gptbot)",
}


def check_live():
    agents = CFG.get("ai_check_agents", UA)
    urls = [SITE + "/", SITE + "/blog/", SITE + "/robots.txt", SITE + "/llms.txt", SITE + "/sitemap.xml"]
    for name, ua in agents.items():
        for u in urls:
            try:
                req = urllib.request.Request(u, headers={"User-Agent": ua})
                with urllib.request.urlopen(req, timeout=20) as r:
                    if r.status != 200:
                        err("live", f"{name} got {r.status} for {u}")
            except Exception as e:  # noqa: BLE001
                err("live", f"{name} could not fetch {u}: {e}")
    for u in (SITE + "/netlify/functions/ai.js", SITE + "/package.json"):
        try:
            urllib.request.urlopen(u, timeout=20)
            err("live", f"{u} is publicly readable")
        except urllib.error.HTTPError as e:
            if e.code != 404:
                warn("live", f"{u} returned {e.code}")
        except Exception:  # noqa: BLE001
            pass


def main():
    for f in public_pages():
        check_page(f)
    check_site_files()
    if "--live" in sys.argv:
        check_live()
    for w in warnings:
        print("WARN ", w)
    for e in errors:
        print("ERROR", e)
    print(f"{len(public_pages())} pages checked: {len(errors)} errors, {len(warnings)} warnings")
    sys.exit(1 if errors else 0)


if __name__ == "__main__":
    main()
