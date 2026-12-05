#!/usr/bin/env python3
"""Write one new PAI blog post (plus its social posts) with Claude.

  1. Takes the next unused topic from topics.txt (or asks Claude for a fresh one).
  2. Asks Claude for a structured post grounded in llms-full.txt: no invented
     PAI features, prices or statistics; UK English; answer-first (AEO/GEO).
  3. Renders templates/post.html -> plantai/blog/<slug>.html with BlogPosting,
     BreadcrumbList and FAQPage JSON-LD.
  4. Writes LinkedIn / Facebook / Instagram / X copy to social/<date>-<slug>.json + .md
  5. Records the topic in published.json.

Needs ANTHROPIC_API_KEY. Usage: python3 autopilot/plantai/generate_post.py [--dry-run]
"""
import html
import json
import re
import sys
from datetime import date
from pathlib import Path

import anthropic

HERE = Path(__file__).resolve().parent
SITE_DIR = HERE.parent.parent / "plantai"
CFG = json.loads((HERE / "config.json").read_text(encoding="utf-8"))
SITE = CFG["site"]
MODEL = "claude-opus-5-5"
PUBLISHED = HERE / "published.json"

ALLOWED_TAGS = {"h2", "h3", "p", "ul", "ol", "li", "strong", "em", "a", "table", "thead", "tbody",
                "tr", "th", "td", "div", "span", "h4", "br"}


def load_published():
    return json.loads(PUBLISHED.read_text(encoding="utf-8")) if PUBLISHED.exists() else []


def existing_slugs():
    return {f.stem for f in (SITE_DIR / "blog").glob("*.html")}


def next_topic(published):
    done = {p["keyword"].lower() for p in published}
    for line in (HERE / "topics.txt").read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "|" not in line:
            continue
        kw, q = [s.strip() for s in line.split("|", 1)]
        if kw.lower() not in done:
            return kw, q
    return None


POST_SCHEMA = {
    "type": "object",
    "additionalProperties": False,
    "required": ["slug", "title", "seo_title", "meta_description", "keyword", "short_answer",
                 "body_html", "faqs", "social", "image"],
    "properties": {
        "slug": {"type": "string", "description": "lowercase-hyphenated, 3-7 words, no dates"},
        "title": {"type": "string", "description": "H1, natural question or statement, <= 70 chars"},
        "seo_title": {"type": "string", "description": "<title>, <= 60 chars, ends with ' | PAI'"},
        "meta_description": {"type": "string", "description": "140-158 chars, contains the keyword"},
        "keyword": {"type": "string"},
        "short_answer": {"type": "string", "description": "40-60 word direct answer to the question, plain text"},
        "body_html": {"type": "string", "description": "article body HTML using only h2,h3,p,ul,ol,li,strong,em,a,table,thead,tbody,tr,th,td"},
        "faqs": {"type": "array", "items": {
            "type": "object", "additionalProperties": False, "required": ["q", "a"],
            "properties": {"q": {"type": "string"}, "a": {"type": "string"}}}},
        "social": {"type": "object", "additionalProperties": False,
                   "required": ["linkedin", "facebook", "instagram", "x"],
                   "properties": {"linkedin": {"type": "string"}, "facebook": {"type": "string"},
                                  "instagram": {"type": "string"}, "x": {"type": "string"}}},
        "image": {"type": "object", "additionalProperties": False, "required": ["eyebrow", "headline", "sub"],
                  "properties": {"eyebrow": {"type": "string", "description": "2-4 word UPPERCASE label"},
                                 "headline": {"type": "string", "description": "<= 48 chars, punchy, strong USP"},
                                 "sub": {"type": "string", "description": "<= 110 chars supporting line"}}},
    },
}

TOPIC_SCHEMA = {"type": "object", "additionalProperties": False, "required": ["keyword", "question"],
                "properties": {"keyword": {"type": "string"}, "question": {"type": "string"}}}

SYSTEM = """You write the PAI blog at plantai.uk for owners of plant hire, groundworks, earthworks,
quarrying and demolition businesses in the UK and Ireland. Readers are practical owner-operators.

Rules you must follow:
- UK English spelling and £ (add € where Ireland is relevant). Plain, direct, no hype.
- Answer the question in the first paragraph. Then explain, with a worked example using clearly
  labelled illustrative figures ("for example", "say") — never present an invented number as a
  survey result, market statistic or official rate. If a figure depends on region or supplier, say so
  and give a range with that caveat.
- Cite only facts you are confident are true and stable (laws, schemes, regulations by their real
  names). If unsure, leave it out rather than guess.
- Mention PAI only where it genuinely helps, using ONLY the product facts below. Never invent PAI
  features, integrations, customers, prices or results. At most two short mentions plus the closing line.
- Structure for answer engines: descriptive H2s phrased as the questions people ask, short paragraphs,
  at least one list or table, a "Key points" H2 near the end with 4-6 bullets.
- 1,100-1,600 words in body_html. 4-6 FAQs, each answer 2-4 sentences, self-contained.
- Internal links: link 1-3 of these where relevant: /plant-hire-software, /plant-hire-rates,
  /muck-away-pricing, /cis-plant-hire, /crane-hire-software, /quarry-management-software, /demolition-software,
  /ireland, /#pricing — and existing posts listed below.
- Social copy: LinkedIn 120-200 words, professional, ends with the post URL placeholder {URL};
  Facebook 60-110 words, premium and confident, lead with PAI's strongest relevant USP
  (profit per machine; AI pricing locked to the user's own rates; unlimited machines on every plan;
  UK VAT/CIS and Irish VAT/RCT built in; 7-day free trial), {URL}; Instagram 80-150 words with 5-8 relevant hashtags and
  "link in bio" instead of the URL; X under 260 characters including {URL}.

PAI product facts (the only source of truth about PAI):
"""


def ask(client, system, user, schema, max_tokens=32000):
    with client.beta.messages.stream(
        model=MODEL,
        max_tokens=max_tokens,
        betas=["server-side-fallback-2026-07-01"],
        fallbacks="default",
        thinking={"type": "adaptive"},
        output_config={"effort": "high", "format": {"type": "json_schema", "schema": schema}},
        system=system,
        messages=[{"role": "user", "content": user}],
    ) as stream:
        msg = stream.get_final_message()
    if msg.stop_reason == "refusal":
        sys.exit("Claude declined this topic; skipping today.")
    if msg.stop_reason == "max_tokens":
        sys.exit("Response hit max_tokens; nothing written.")
    text = "".join(b.text for b in msg.content if b.type == "text")
    return json.loads(text)


def clean_slug(s):
    s = re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")
    return "-".join(s.split("-")[:8])


def sanitize(body):
    """Strip anything that isn't plain article markup (no scripts, styles, iframes, handlers)."""
    body = re.sub(r"<(script|style|iframe|object|embed|form)[^>]*>.*?</\1>", "", body, flags=re.S | re.I)
    body = re.sub(r"\son\w+\s*=\s*(\"[^\"]*\"|'[^']*')", "", body, flags=re.I)
    body = re.sub(r"href\s*=\s*\"\s*javascript:[^\"]*\"", 'href="#"', body, flags=re.I)

    def tag(m):
        name = m.group(2).lower()
        return m.group(0) if name in ALLOWED_TAGS else ""
    body = re.sub(r"<(/?)([a-zA-Z0-9]+)[^>]*>", tag, body)
    body = re.sub(r"<h1[^>]*>.*?</h1>", "", body, flags=re.S | re.I)
    return body.strip()


def main():
    dry = "--dry-run" in sys.argv
    client = anthropic.Anthropic()
    published = load_published()
    facts = (SITE_DIR / "llms-full.txt").read_text(encoding="utf-8")
    posts_list = "\n".join(f"- /blog/{s}" for s in sorted(existing_slugs()) if s != "index")

    topic = next_topic(published)
    if not topic:
        t = ask(client, "You plan blog topics for a UK/IE plant hire software company.",
                "Propose one new long-tail search topic plant hire / earthworks / quarry / demolition owners "
                "actually search for, that does NOT overlap these existing posts:\n" + posts_list +
                "\n" + "\n".join(p["keyword"] for p in published), TOPIC_SCHEMA, 4000)
        topic = (t["keyword"], t["question"])
    keyword, question = topic
    print(f"topic: {keyword} | {question}")

    today = date.today()
    data = ask(client, SYSTEM + facts,
               f"Primary keyword: {keyword}\nQuestion the post must answer: {question}\n"
               f"Today's date: {today.isoformat()}\nExisting posts you may link to:\n{posts_list}",
               POST_SCHEMA)

    slug = clean_slug(data["slug"] or keyword)
    if slug in existing_slugs():
        slug = f"{slug}-{today.strftime('%Y%m')}"
    url = f"{SITE}/blog/{slug}"
    body = sanitize(data["body_html"])
    words = len(re.sub(r"<[^>]+>", " ", body).split())
    seo_title = data["seo_title"].strip()
    if len(seo_title) > 60:
        seo_title = seo_title[:57].rsplit(" ", 1)[0] + " | PAI"

    author = {"@type": CFG["author"]["type"], "name": CFG["author"]["name"], "url": SITE}
    org = {"@type": "Organization", "name": CFG["name"], "url": SITE,
           "logo": {"@type": "ImageObject", "url": f"{SITE}/icon-512.png"}}
    ld = {"@context": "https://schema.org", "@graph": [
        {"@type": "BlogPosting", "@id": url + "#article", "headline": data["title"],
         "description": data["meta_description"], "url": url, "mainEntityOfPage": url,
         "datePublished": today.isoformat(), "dateModified": today.isoformat(), "inLanguage": "en-GB",
         "keywords": keyword, "wordCount": words, "author": author, "publisher": org,
         "image": f"{SITE}/og-image.jpg",
         "speakable": {"@type": "SpeakableSpecification", "cssSelector": ["h1", ".direct-answer"]}},
        {"@type": "BreadcrumbList", "itemListElement": [
            {"@type": "ListItem", "position": 1, "name": "Home", "item": SITE + "/"},
            {"@type": "ListItem", "position": 2, "name": "Blog", "item": SITE + "/blog/"},
            {"@type": "ListItem", "position": 3, "name": data["title"], "item": url}]},
        {"@type": "FAQPage", "mainEntity": [
            {"@type": "Question", "name": f["q"], "acceptedAnswer": {"@type": "Answer", "text": f["a"]}}
            for f in data["faqs"]]},
    ]}
    e = html.escape
    faq_html = "\n".join(f"<details><summary>{e(f['q'])}</summary><p>{e(f['a'])}</p></details>"
                         for f in data["faqs"])
    page = (HERE / "templates" / "post.html").read_text(encoding="utf-8")
    repl = {
        "SEO_TITLE": e(seo_title), "META_DESCRIPTION": e(data["meta_description"]), "URL": url,
        "TITLE": e(data["title"]), "DATE": today.isoformat(),
        "JSON_LD": json.dumps(ld, indent=2, ensure_ascii=False).replace("</", "<\\/"),
        "KEYWORD": e(keyword), "AUTHOR": e(CFG["author"]["name"]),
        "DATE_HUMAN": today.strftime("%-d %B %Y"), "READ_MIN": str(max(3, round(words / 220))),
        "SHORT_ANSWER": e(data["short_answer"]), "BODY": body, "FAQ_HTML": faq_html,
        "CTA_LINE": "See profit per machine for your own fleet — 7-day free trial, nothing charged upfront.",
        "YEAR": str(today.year),
    }
    for k, v in repl.items():
        page = page.replace("{{" + k + "}}", v)
    if "{{" in page:
        sys.exit("Template placeholder left unfilled: " + re.search(r"{{\w+}}", page).group(0))

    social = {k: v.replace("{URL}", url) for k, v in data["social"].items()}
    if dry:
        print(json.dumps({"slug": slug, "title": data["title"], "words": words, "social": social}, indent=2))
        return

    (SITE_DIR / "blog" / f"{slug}.html").write_text(page, encoding="utf-8")
    sdir = HERE / "social"
    sdir.mkdir(exist_ok=True)
    stem = f"{today.isoformat()}-{slug}"
    (sdir / f"{stem}.json").write_text(json.dumps({"url": url, "title": data["title"], **social},
                                                  indent=2, ensure_ascii=False), encoding="utf-8")
    (sdir / f"{stem}.md").write_text(
        f"# {data['title']}\n\n{url}\n\n" + "\n\n".join(f"## {k.title()}\n\n{v}" for k, v in social.items()) + "\n",
        encoding="utf-8")
    # also queue today's Facebook/Instagram post (image rendered by render_social_images.js)
    cal_f = sdir / f"auto-{today.strftime('%Y-%m')}.json"
    cal = json.loads(cal_f.read_text(encoding="utf-8")) if cal_f.exists() else {"posts": []}
    scheduled = set()
    for f in sdir.glob("*.json"):
        try:
            scheduled |= {p["date"] for p in json.loads(f.read_text(encoding="utf-8")).get("posts", [])}
        except (ValueError, AttributeError, KeyError):
            pass
    if today.isoformat() not in scheduled:
        cal["posts"].append({"date": today.isoformat(), "theme": keyword, "link": url, **data["image"],
                             "facebook": social["facebook"], "instagram": social["instagram"]})
        cal_f.write_text(json.dumps(cal, indent=2, ensure_ascii=False), encoding="utf-8")
    published.append({"date": today.isoformat(), "keyword": keyword, "slug": slug, "url": url})
    PUBLISHED.write_text(json.dumps(published, indent=2), encoding="utf-8")
    print(f"wrote blog/{slug}.html ({words} words) and social/{stem}.json")


if __name__ == "__main__":
    main()
