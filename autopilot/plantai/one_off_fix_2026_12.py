#!/usr/bin/env python3
"""One-off fixes from the December 2026 audit (see AUDIT.md).

Kept in the repo so the changes can be reviewed and re-applied to a fresh
export of the site. It's idempotent: running it twice changes nothing more.
Run:  python3 autopilot/plantai/one_off_fix_2026_12.py
"""
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent.parent / "plantai"
SITE = "https://www.plantai.uk"
CLEAN_PAGES = ["plant-hire-software", "plant-hire-rates", "muck-away-pricing",
               "crane-hire-software", "quarry-management-software",
               "demolition-software", "ireland"]
BLOG_SLUGS = [p.stem for p in (ROOT / "blog").glob("*.html") if p.stem != "index"]
MARKETING = ["index.html", "ireland.html", "404.html"] + [f"{p}.html" for p in CLEAN_PAGES if p != "ireland"]

changed = {}


def edit(path, fn):
    p = ROOT / path
    before = p.read_text(encoding="utf-8")
    after = fn(before)
    if after != before:
        p.write_text(after, encoding="utf-8")
        changed[path] = changed.get(path, 0) + 1


def all_html():
    return [str(p.relative_to(ROOT)) for p in ROOT.rglob("*.html")
            if "node_modules" not in p.parts and "_templates" not in p.parts]


# ── S1/S2/S5: one clean URL per page ─────────────────────────────────────────
def clean_urls(h):
    for slug in BLOG_SLUGS:
        h = h.replace(f"{SITE}/blog/{slug}.html", f"{SITE}/blog/{slug}")
        h = h.replace(f'href="/blog/{slug}.html', f'href="/blog/{slug}')
    for page in CLEAN_PAGES:
        h = h.replace(f"{SITE}/{page}.html", f"{SITE}/{page}")
        h = re.sub(rf'href="/?{page}\.html', f'href="/{page}', h)
    h = h.replace(f"{SITE}/cookie-policy.html", f"{SITE}/cookies.html")
    h = h.replace('href="/index.html"', 'href="/"')
    return h


for f in all_html() + ["llms.txt", "llms-full.txt"]:
    edit(f, clean_urls)

# ── M4: (REVERTED 5 Dec 2026 at owner's request: splash stays on entry pages) splash screen off marketing pages ────────────────────────────────────
# ── M3: app service worker only inside the app ───────────────────────────────
SW_RE = re.compile(r"if\('serviceWorker' in navigator\)\{ window\.addEventListener\('load',\(\)=>navigator\.serviceWorker\.register\('/sw\.js'\)\.catch\(\(\)=>\{\}\)\); \}")
for f in MARKETING:
    edit(f, lambda h: h.replace('<script src="/pai-splash.js" defer></script>\n', "")
                       .replace('<script src="/pai-splash.js" defer></script>', ""))
    edit(f, lambda h: SW_RE.sub("/* PAI app service worker is registered by the dashboard only (keeps marketing pages light on mobile) */", h))

# ── M7: base64 photo → cached, lazy-loaded file ──────────────────────────────
B64_IMG = re.compile(r'<img src="data:image/jpeg;base64,[A-Za-z0-9+/=]+" alt="" width="1000" height="666" style="display:block;width:100%;height:auto">')
PICTURE = ('<picture><source srcset="/assets/excavator-earthworks.webp" type="image/webp">'
           '<img src="/assets/excavator-earthworks.jpg" alt="Tracked excavator on a UK earthworks site" '
           'width="1000" height="666" loading="lazy" decoding="async" style="display:block;width:100%;height:auto"></picture>')
for f in ["index.html", "ireland.html"]:
    edit(f, lambda h: B64_IMG.sub(PICTURE, h))

# ── M2: close the demo section and restore the video ─────────────────────────
VIDEO = '''
  <div class="pai-yt" data-yt="lf3fkgrjEf8" style="max-width:880px;margin:28px auto 0">
    <button type="button" class="pai-yt-btn" aria-label="Play the PAI demo video">
      <img src="https://i.ytimg.com/vi/lf3fkgrjEf8/hqdefault.jpg" alt="PAI demo video: plant and machinery management software walkthrough" width="480" height="360" loading="lazy" decoding="async">
      <span class="pai-yt-play" aria-hidden="true"></span>
    </button>
  </div>
</section>
'''
DEMO_END = "they are not PAI&rsquo;s prices or a price list. In your account, every figure comes from your own machines and your own rates.</span></p>\n"


def fix_demo(h):
    if 'class="pai-yt"' in h:
        return h
    i = h.find('class="s demo-s"')
    if i < 0:
        return h
    j = h.find(DEMO_END, i)
    nxt = h.find("<section", i + 1)
    if j < 0 or h.find("</section>", i) < nxt:   # already closed, or text changed
        return h
    j += len(DEMO_END)
    return h[:j] + VIDEO + h[j:]


edit("index.html", fix_demo)

# ── S11: broken markup in contact blocks ─────────────────────────────────────
def fix_contact(h):
    i = h.find('<section class="cta-s" id="contact"')
    if i < 0:
        return h
    end = h.find("</section>", i)
    block = h[i:end]
    if '<div class="cta-links">' in block:
        return h
    k = block.find('<a class="cta-link"')
    if k < 0 or block.count("<div") >= block.count("</div>"):
        return h
    block = block[:k] + '<div class="cta-links">\n  ' + block[k:]
    return h[:i] + block + h[end:]


for f in ["index.html", "ireland.html"]:
    edit(f, fix_contact)


def fix_double_close(h):
    out = []
    for line in h.split("\n"):
        if "</svg></div></div>" in line and line.count("<div") < line.count("</div>"):
            line = line.replace("</svg></div></div>", "</svg></div>", 1)
        out.append(line)
    return "\n".join(out)


edit("ireland.html", fix_double_close)


def close_why_grid(h):   # the 5-card grid in #why was never closed
    if "<!-- /why grid -->" in h:
        return h
    i = h.find("Tax worked out for you")
    if i < 0:
        return h
    j = h.find("    </div>\n", i) + len("    </div>\n")
    return h[:j] + "  </div><!-- /why grid -->\n" + h[j:]


edit("ireland.html", close_why_grid)

# ── S6: 404 must not claim a canonical ───────────────────────────────────────
edit("404.html", lambda h: re.sub(r'<link rel="canonical" href="[^"]*/404\.html">\n?', "", h))

# ── M1/M5/M6/M9 + video: mobile layer, injected once per page ────────────────
MOBILE_CSS = '''<style id="pai-mobile">
/* PAI mobile layer — Dec 2026 audit */
.kps-fleet{overflow-x:auto;-webkit-overflow-scrolling:touch}
.kps-fleet table{min-width:560px}
img,video,iframe{max-width:100%}
.pai-yt-btn{position:relative;display:block;width:100%;aspect-ratio:16/9;border:1px solid rgba(255,255,255,.08);border-radius:16px;overflow:hidden;background:#000;cursor:pointer;padding:0}
.pai-yt-btn img{width:100%;height:100%;object-fit:cover;display:block;opacity:.85}
.pai-yt-play{position:absolute;left:50%;top:50%;width:76px;height:54px;margin:-27px 0 0 -38px;border-radius:14px;background:#e8293b;box-shadow:0 10px 30px rgba(0,0,0,.45)}
.pai-yt-play::after{content:"";position:absolute;left:31px;top:16px;border-style:solid;border-width:11px 0 11px 18px;border-color:transparent transparent transparent #fff}
.pai-yt iframe{width:100%;aspect-ratio:16/9;border:0;border-radius:16px;display:block}
.m-more{display:none}
@media (max-width:760px){
  html,body{overflow-x:hidden}
  input,select,textarea{font-size:16px!important}
  .m-fold{max-height:560px;overflow:hidden;position:relative}
  .m-fold::after{content:"";position:absolute;left:0;right:0;bottom:0;height:140px;background:linear-gradient(rgba(10,13,16,0),var(--bg,#0a0d10));pointer-events:none}
  .m-fold.m-open{max-height:none}
  .m-fold.m-open::after{display:none}
  .m-more{display:flex;align-items:center;justify-content:center;gap:8px;width:calc(100% - 10%);margin:-6px auto 30px;padding:14px 18px;border-radius:12px;border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.04);color:#eef0f2;font:700 15px/1.2 Inter,system-ui,sans-serif;cursor:pointer;min-height:48px}
}
</style>
'''

MOBILE_JS = '''<script id="pai-mobile-js">
/* PAI mobile layer — fold very long sections on phones (content stays in the page for search engines) */
(function(){
  var KEEP=['pricing','faq','contact','roi-calc','pai-chat-section'];
  function fold(){
    if(!window.matchMedia('(max-width:760px)').matches) return;
    var main=document.getElementById('main')||document.querySelector('main'); if(!main) return;
    var secs=main.querySelectorAll(':scope > section'); var n=0;
    for(var i=0;i<secs.length;i++){
      var s=secs[i];
      if(KEEP.indexOf(s.id)>-1||/\\b(hero|cta-s|demo-s|broch-s)\\b/.test(s.className)||s.classList.contains('m-fold')) continue;
      if(s.offsetHeight<1100) continue;
      if(!s.id) s.id='pai-sec-'+(++n);
      s.classList.add('m-fold');
      var h=s.querySelector('h2'); var label=h?h.textContent.replace(/\\s+/g,' ').trim().slice(0,60):'this section';
      var b=document.createElement('button'); b.type='button'; b.className='m-more';
      b.setAttribute('aria-expanded','false'); b.setAttribute('aria-controls',s.id);
      b.innerHTML='Show more <span aria-hidden="true">&#9662;</span>'; b.setAttribute('aria-label','Show more: '+label);
      b.addEventListener('click',(function(sec,btn){return function(){
        var open=sec.classList.toggle('m-open'); btn.setAttribute('aria-expanded',open?'true':'false');
        btn.innerHTML=open?'Show less <span aria-hidden="true">&#9652;</span>':'Show more <span aria-hidden="true">&#9662;</span>';
        if(!open) sec.scrollIntoView({block:'start'});
      };})(s,b));
      s.parentNode.insertBefore(b,s.nextSibling);
    }
  }
  function openFor(id){ var t=id&&document.getElementById(id); var f=t&&t.closest&&t.closest('.m-fold');
    if(f&&!f.classList.contains('m-open')){ var b=document.querySelector('.m-more[aria-controls="'+f.id+'"]'); if(b) b.click(); } }
  document.addEventListener('click',function(e){ var a=e.target.closest&&e.target.closest('a[href^="#"]'); if(a) openFor(a.getAttribute('href').slice(1)); });
  window.addEventListener('hashchange',function(){ openFor(location.hash.slice(1)); });
  document.addEventListener('click',function(e){ var b=e.target.closest&&e.target.closest('.pai-yt-btn'); if(!b) return;
    var w=b.parentNode, id=w.getAttribute('data-yt'); var f=document.createElement('iframe');
    f.src='https://www.youtube-nocookie.com/embed/'+id+'?autoplay=1&rel=0'; f.title='PAI demo video';
    f.allow='accelerometer; autoplay; encrypted-media; gyroscope; picture-in-picture'; f.allowFullscreen=true; w.replaceChild(f,b); });
  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',fold); else fold();
})();
</script>
'''

for f in MARKETING:
    edit(f, lambda h: h if 'id="pai-mobile"' in h else h.replace("</head>", MOBILE_CSS + "</head>", 1))
    edit(f, lambda h: h if 'id="pai-mobile-js"' in h else (lambda i: h[:i] + MOBILE_JS + h[i:])(h.rindex("</body>")))

# ── M9: blog nav stays usable on phones ──────────────────────────────────────
BLOG_NAV_CSS = '<style id="pai-blog-mobile">@media(max-width:600px){.nav-links{display:flex!important;gap:14px!important;font-size:.85rem}.nav-cta{display:none}.nav-inner{gap:12px}}</style>\n'
for f in [f"blog/{s}.html" for s in BLOG_SLUGS] + ["blog/index.html"]:
    edit(f, lambda h: h if 'id="pai-blog-mobile"' in h else h.replace("</head>", BLOG_NAV_CSS + "</head>", 1))

# ── S8: blog titles ≤ 60 characters ──────────────────────────────────────────
TITLES = {
    "demolition-fleet-management": "Demolition Fleet Management Software UK | PAI",
    "earthworks-software-uk": "Earthworks Software UK: Takeoffs & Muck Away | PAI",
    "plant-hire-management-software": "Plant Hire Management Software Guide 2026 | PAI",
    "plant-hire-software-uk": "Plant Hire Software UK: What to Look For | PAI",
    "quarry-management-software": "Quarry Management Software for Small Operators | PAI",
}
for slug, t in TITLES.items():
    assert len(t) <= 60, (slug, len(t))
    edit(f"blog/{slug}.html", lambda h, t=t: re.sub(r"<title>.*?</title>", f"<title>{t}</title>", h, count=1, flags=re.S))

# ── S7: retired plugin manifest pointing at a missing openapi.json ───────────
ai_plugin = ROOT / ".well-known" / "ai-plugin.json"
if ai_plugin.exists():
    ai_plugin.unlink()
    changed[".well-known/ai-plugin.json"] = "deleted"

for k, v in sorted(changed.items()):
    print(f"{k}: {v}")
