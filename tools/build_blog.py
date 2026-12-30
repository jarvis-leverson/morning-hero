#!/usr/bin/env python3
"""Builds the Every.Damn.Day blog for themorninghero.com.

Posts live in blog/posts/*.md with front matter:
  title, date (YYYY-MM-DD), description, slug (optional), youtube (video id, optional),
  keywords (list, optional), draft (true to keep it off the live site)

Run:  python3 tools/build_blog.py            -> writes into site/
      python3 tools/build_blog.py --drafts OUT -> copies site/ to OUT and includes drafts (preview)
Writes: blog/index.html, blog/<slug>/index.html, blog/feed.xml, sitemap.xml, robots.txt
"""
from email.utils import parsedate_to_datetime
import datetime, html, json, math, re, shutil, sys
from pathlib import Path
import markdown, yaml

ROOT = Path(__file__).resolve().parent.parent
POSTS = ROOT / "blog" / "posts"
DOMAIN = "https://themorninghero.com"
BLOG_NAME = "Every.Damn.Day"
BLOG_DESC = "A short daily episode from Jarvis Leverson on winning your morning, winning your day, and building a five star life."
AUTHOR = "Jarvis Leverson"
OG_DEFAULT = DOMAIN + "/img/every-damn-day-share.jpg"

def esc(s): return html.escape(str(s), quote=True)

def slugify(s):
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")[:70].strip("-")

def load_posts(include_drafts):
    posts = []
    for f in sorted(POSTS.glob("*.md")):
        raw = f.read_text()
        m = re.match(r"^---\n(.*?)\n---\n(.*)$", raw, re.S)
        if not m: raise SystemExit(f"{f.name}: missing front matter")
        meta = yaml.safe_load(m.group(1)) or {}
        if meta.get("draft") and not include_drafts: continue
        d = meta["date"]
        if isinstance(d, str): d = datetime.date.fromisoformat(d)
        body_md = m.group(2).strip()
        words = len(re.findall(r"\w+", body_md))
        posts.append({
            "title": meta["title"], "date": d, "description": meta.get("description", ""),
            "slug": meta.get("slug") or slugify(meta["title"]),
            "youtube": meta.get("youtube"), "cta": meta.get("cta"), "keywords": meta.get("keywords") or [],
            "draft": bool(meta.get("draft")),
            "audio": meta.get("audio"), "audio_bytes": meta.get("audio_bytes"), "duration": meta.get("duration"),
            "html": markdown.markdown(body_md, extensions=["extra", "smarty"]),
            "minutes": max(1, math.ceil(words / 230)),
        })
    posts.sort(key=lambda p: p["date"], reverse=True)
    return posts

def nice_date(d): return d.strftime("%B %-d, %Y")
def iso(d): return d.isoformat() + "T05:00:00-08:00"
def thumb(p): return f"https://i.ytimg.com/vi/{p['youtube']}/hqdefault.jpg" if p["youtube"] else None

CSS = """
:root{color-scheme:light dark;--bg:light-dark(#f6f4ef,#121110);--ink:light-dark(#141414,#f4f4f2);--soft:light-dark(#5d5d58,#bdbdb6);--grey:light-dark(#ffffff,#1c1c1b);--line:light-dark(#e4e3dd,#2c2c2a);--or:#f26b1d;--ortext:light-dark(#b84a0c,#ff9a55);--onor:#111111}
*{box-sizing:border-box;min-width:0}
body{margin:0;background:var(--bg);color:var(--ink);font:17px/1.6 Inter,system-ui,sans-serif;overflow-x:clip}
h1,h2,h3{font-family:"Space Grotesk",system-ui,sans-serif;margin:0;line-height:1.08;text-wrap:balance;letter-spacing:-.02em}
h1{font-size:clamp(38px,9vw,58px)}h2{font-size:clamp(26px,6vw,34px)}h3{font-size:21px}
p{margin:0}
.wrap{max-width:680px;margin:0 auto}
.band{padding:56px max(6vw,22px)}
.line{border-top:1px solid var(--line)}
.nav{position:sticky;top:0;z-index:5;display:flex;justify-content:space-between;align-items:center;gap:12px;padding:12px max(6vw,22px);background:color-mix(in srgb,var(--bg) 85%,transparent);backdrop-filter:blur(10px);border-bottom:1px solid var(--line)}
.logo{display:flex;align-items:center;gap:8px;font:700 18px "Space Grotesk",sans-serif;color:var(--ink);text-decoration:none}
.logo svg{flex:none}
@media(max-width:480px){.navr a.tl{display:none}}
.navr{display:flex;align-items:center;gap:16px}.navr a.tl{color:var(--soft);font-weight:600;font-size:15px;text-decoration:none}
.btn{display:flex;align-items:center;justify-content:center;min-height:56px;padding:0 22px;border-radius:14px;border:0;background:var(--ink);color:var(--bg);font:600 17px Inter,sans-serif;text-decoration:none;cursor:pointer;width:100%}
.btn.or{background:var(--or);color:var(--onor)}
.btn.sm{min-height:44px;width:auto;padding:0 16px;font-size:15px;border-radius:999px}
.btn.ghost{background:transparent;color:inherit;border:1.5px solid currentColor}
a:focus-visible,button:focus-visible{outline:3px solid var(--or);outline-offset:3px}
.kick{font-weight:600;color:var(--ortext);font-size:15px;margin-bottom:10px}
.soft{color:var(--soft)}
.lede{font-size:19px;color:var(--soft);margin-top:16px}
.meta{display:flex;flex-wrap:wrap;gap:6px 14px;margin-top:18px;font-size:14px;color:var(--soft);font-weight:500}
.crumb{font-size:14px;color:var(--soft);margin-bottom:14px}.crumb a{color:var(--ortext);font-weight:600;text-decoration:none}
.vid{position:relative;aspect-ratio:16/9;border-radius:20px;overflow:hidden;background:linear-gradient(160deg,#3a2414,#f26b1d);margin:28px 0 8px;border:0;padding:0;width:100%;cursor:pointer;display:block}
.vid img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.vid iframe{position:absolute;inset:0;width:100%;height:100%;border:0}
.vid .pb{position:absolute;left:50%;top:50%;width:76px;height:76px;margin:-38px 0 0 -38px;border-radius:50%;background:var(--or);display:flex;align-items:center;justify-content:center;box-shadow:0 8px 30px rgba(0,0,0,.35)}
.vid .ph{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;color:#fff;font:600 15px Inter,sans-serif;padding:20px;text-align:center}
.prose{font-size:18px;line-height:1.7;margin-top:28px}
.prose p,.prose ul,.prose ol,.prose blockquote{margin:0 0 20px}
.prose h2{margin:40px 0 14px}.prose h3{margin:30px 0 10px}
.prose ul,.prose ol{padding-left:22px}.prose li{margin-bottom:8px}
.prose blockquote{border-left:4px solid var(--or);padding:4px 0 4px 18px;font:700 22px/1.35 "Space Grotesk",sans-serif}
.prose blockquote p{margin:0}
.prose a{color:var(--ortext)}
.prose strong{font-weight:700}
.prose img{display:block;width:100%;height:auto;border-radius:18px;margin:22px 0}
.cta{margin-top:40px;padding:30px 24px;border-radius:24px;background:#141414;color:#f4f4f2}
.cta .kick{color:#ff9a55}.cta p{color:#c9c9c4;margin:12px 0 22px}
.cta .stack{display:flex;flex-direction:column;gap:10px}
.cards{display:flex;flex-direction:column;gap:14px;margin-top:24px}
.card{display:flex;gap:16px;padding:14px;border-radius:20px;background:var(--grey);color:var(--ink);text-decoration:none;border:1.5px solid transparent;transition:border-color .2s;box-shadow:0 1px 2px rgba(0,0,0,.05)}
.card:hover{border-color:var(--or)}
.card .th{flex:none;width:132px;aspect-ratio:16/9;border-radius:12px;overflow:hidden;background:linear-gradient(160deg,#3a2414,#f26b1d);position:relative}
.card .th img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.card .d{font-size:13px;font-weight:600;color:var(--soft)}
.card h3{margin:4px 0 6px;font-size:19px}
.card p{font-size:15px;color:var(--soft);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
@media(max-width:520px){.card{flex-direction:column}.card .th{width:100%}}
.pod{padding:18px;border-radius:20px;background:var(--grey);box-shadow:0 1px 2px rgba(0,0,0,.05)}
.pod .d{font-size:13px;font-weight:600;color:var(--soft)}
.pod h3{margin:4px 0 12px;font-size:19px}
.pod audio{display:block;width:100%;height:44px}
.empty{margin-top:24px;padding:28px 22px;border-radius:20px;background:var(--grey);text-align:center}
.draft{background:#f26b1d;color:#111;font-weight:600;font-size:14px;text-align:center;padding:8px}
footer{padding:28px max(6vw,22px);display:flex;flex-wrap:wrap;justify-content:space-between;gap:10px;font-size:14px;color:var(--soft);border-top:1px solid var(--line)}
footer a{color:var(--soft)}
"""

LOGO = '<svg width="36" height="19" viewBox="0 0 60 32" aria-hidden="true" style="margin-top:-4px"><circle cx="30" cy="32" r="28" fill="#f26b1d" opacity=".16"/><circle cx="30" cy="32" r="21.5" fill="#f26b1d" opacity=".32"/><circle cx="30" cy="32" r="15" fill="#f26b1d"/></svg>'
PLAY = '<svg width="30" height="30" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z" fill="#111"/></svg>'

def page(rel, title, desc, canonical, body, og_image=None, og_type="website", jsonld=None, extra_head=""):
    ld = "".join(f'<script type="application/ld+json">{json.dumps(j, ensure_ascii=False)}</script>\n' for j in (jsonld or []))
    img = og_image or OG_DEFAULT
    return f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{esc(title)}</title>
<meta name="description" content="{esc(desc)}">
<link rel="canonical" href="{canonical}">
<meta name="author" content="{AUTHOR}">
<meta property="og:type" content="{og_type}">
<meta property="og:site_name" content="Morning Hero">
<meta property="og:title" content="{esc(title)}">
<meta property="og:description" content="{esc(desc)}">
<meta property="og:url" content="{canonical}">
<meta property="og:image" content="{img}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="{esc(title)}">
<meta name="twitter:description" content="{esc(desc)}">
<meta name="twitter:image" content="{img}">
<link rel="alternate" type="application/rss+xml" title="{BLOG_NAME}" href="{DOMAIN}/blog/feed.xml">
<link rel="icon" href="{rel}apple-touch-icon.png">
<link rel="apple-touch-icon" href="{rel}apple-touch-icon.png">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&family=Space+Grotesk:wght@500;700&display=swap" rel="stylesheet">
{extra_head}<style>{CSS}</style>
{ld}</head>
<body>
<nav class="nav" aria-label="Main">
  <a class="logo" href="{rel}index.html">{LOGO}Morning Hero</a>
  <div class="navr"><a class="tl" href="{rel}blog/">Episodes</a><a class="btn sm" href="{rel}index.html#start" data-signup="blog nav">Start free</a></div>
</nav>
{body}
<footer><span>© Morning Hero · <a href="{rel}blog/">Every.Damn.Day</a> · <a href="{rel}tribe.html">Morning Huddle</a> · <a href="{rel}coaching.html">Coaching</a> · <a href="{rel}speaker.html">Speaking</a></span><a href="{rel}index.html">Back to home</a></footer>
<script src="{rel}supabase.js"></script>
<script src="{rel}signup.js"></script>
<script>
document.querySelectorAll('button.vid[data-yt]').forEach(function(b){{b.addEventListener('click',function(){{
var f=document.createElement('iframe');f.src='https://www.youtube-nocookie.com/embed/'+b.dataset.yt+'?autoplay=1&rel=0';
f.allow='accelerometer; autoplay; encrypted-media; gyroscope; picture-in-picture';f.allowFullscreen=true;f.title=b.getAttribute('aria-label');
var d=document.createElement('div');d.className='vid';d.appendChild(f);b.replaceWith(d);}})}});
</script>
</body>
</html>
"""

def card(p, rel):
    t = thumb(p)
    img = f'<img src="{t}" alt="" loading="lazy">' if t else ""
    return (f'<a class="card" href="{rel}blog/{p["slug"]}/"><span class="th">{img}</span><span>'
            f'<span class="d">{nice_date(p["date"])} · {p["minutes"]} min read</span>'
            f'<h3>{esc(p["title"])}</h3><p>{esc(p["description"])}</p></span></a>')

def post_page(p, posts):
    rel = "../../"
    url = f"{DOMAIN}/blog/{p['slug']}/"
    if p["youtube"]:
        video = (f'<button class="vid" data-yt="{esc(p["youtube"])}" aria-label="Play video: {esc(p["title"])}">'
                 f'<img src="https://i.ytimg.com/vi/{esc(p["youtube"])}/hqdefault.jpg" alt=""><span class="pb">{PLAY}</span></button>')
    elif p["draft"]:
        video = '<div class="vid"><span class="ph">The YouTube video plays here</span></div>'
    else:
        video = ""
    listen = ""
    if p["audio"]:
        listen = (f'<div class="pod" style="margin-top:16px"><span class="d">Prefer to listen? {max(1, round(int(p["duration"] or 0) / 60))} min</span>'
                  f'<audio style="margin-top:10px" controls preload="none" src="{esc(p["audio"].replace(DOMAIN + "/", rel))}" aria-label="{esc(p["title"])}"></audio></div>')
    more = [q for q in posts if q is not p][:3]
    more_html = (f'<section class="band line"><div class="wrap"><div class="kick">Keep going</div><h2>More episodes</h2>'
                 f'<div class="cards">{"".join(card(q, rel) for q in more)}</div></div></section>') if more else ""
    if p["cta"] == "coaching":  # posts whose next step is a call with Jarvis
        cta = f"""<aside class="cta">
      <div class="kick">Free 30 minute session</div>
      <h2>Get your blueprint for 2027.</h2>
      <p>Sit down one on one with Jarvis. Get clear on your vision, turn it into measurable goals, and walk away with your Success Blueprint.</p>
      <div class="stack"><a class="btn or" href="{rel}coaching.html">Book your free session</a><a class="btn ghost" href="https://app.themorninghero.com/?signup" data-signup="blog {esc(p['slug'])}">Or try the 7 Day Challenge</a></div>
    </aside>"""
    else:
        cta = f"""<aside class="cta">
      <div class="kick">The free 7 Day Challenge</div>
      <h2>Win 7 days in a row.</h2>
      <p>Write your wants. Set your intentions. Leave no blank space. The Morning Hero app walks you through it in about 5 minutes a day.</p>
      <div class="stack"><a class="btn or" href="https://app.themorninghero.com/?signup" data-signup="blog {esc(p['slug'])}">Start the free 7 Day Challenge</a><a class="btn ghost" href="{rel}tribe.html">Join the live Morning Huddle</a></div>
    </aside>"""
    body = f"""{'<div class="draft">Preview only. This post is not live.</div>' if p['draft'] else ''}
<main>
<article class="band" style="padding-top:30px">
  <div class="wrap">
    <div class="crumb"><a href="{rel}blog/">{BLOG_NAME}</a></div>
    <h1>{esc(p['title'])}</h1>
    <p class="lede">{esc(p['description'])}</p>
    <div class="meta"><span>By {AUTHOR}</span><time datetime="{p['date'].isoformat()}">{nice_date(p['date'])}</time><span>{p['minutes']} min read</span></div>
    {video}
    {listen}
    <div class="prose">{p['html']}</div>
    {cta}
  </div>
</article>
{more_html}
</main>"""
    org = {"@type": "Organization", "name": "Morning Hero", "url": DOMAIN, "logo": {"@type": "ImageObject", "url": DOMAIN + "/apple-touch-icon.png"}}
    person = {"@type": "Person", "name": AUTHOR, "url": DOMAIN + "/speaker.html"}
    art = {"@context": "https://schema.org", "@type": "BlogPosting", "headline": p["title"], "description": p["description"],
           "datePublished": iso(p["date"]), "dateModified": iso(p["date"]), "author": person, "publisher": org,
           "mainEntityOfPage": url, "image": thumb(p) or OG_DEFAULT, "keywords": ", ".join(p["keywords"]) or None,
           "isPartOf": {"@type": "Blog", "name": BLOG_NAME, "url": DOMAIN + "/blog/"}}
    art = {k: v for k, v in art.items() if v}
    ld = [art, {"@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": [
        {"@type": "ListItem", "position": 1, "name": "Home", "item": DOMAIN + "/"},
        {"@type": "ListItem", "position": 2, "name": BLOG_NAME, "item": DOMAIN + "/blog/"},
        {"@type": "ListItem", "position": 3, "name": p["title"], "item": url}]}]
    if p["youtube"]:
        art["video"] = {"@type": "VideoObject", "name": p["title"], "description": p["description"],
                        "thumbnailUrl": f"https://i.ytimg.com/vi/{p['youtube']}/hqdefault.jpg", "uploadDate": iso(p["date"]),
                        "embedUrl": f"https://www.youtube.com/embed/{p['youtube']}", "contentUrl": f"https://www.youtube.com/watch?v={p['youtube']}"}
    extra = '<meta name="robots" content="noindex">\n' if p["draft"] else ""
    extra += f'<meta property="article:published_time" content="{iso(p["date"])}">\n'
    return page(rel, f"{p['title']} | Morning Hero", p["description"], url, body, thumb(p), "article", ld, extra)

def archive():
    f = ROOT / "blog" / "podcast-archive.json"
    return json.loads(f.read_text()) if f.exists() else []

def archive_cards(rel):
    out = ""
    for e in archive():
        d = parsedate_to_datetime(e["pubdate"]).date()
        src = e["audio"].replace(DOMAIN + "/", rel)
        out += (f'<div class="pod"><span class="d">{nice_date(d)} · {max(1, round(e["duration"] / 60))} min listen</span>'
                f'<h3>{esc(e["title"])}</h3><audio controls preload="none" src="{esc(src)}" aria-label="{esc(e["title"])}"></audio></div>')
    return out

def index_page(posts):
    rel = "../"
    old = archive_cards(rel)
    if old:
        listing = f'<div class="cards">{"".join(card(p, rel) for p in posts)}{old}</div>'
    elif posts:
        listing = f'<div class="cards">{"".join(card(p, rel) for p in posts)}</div>'
    else:
        listing = ('<div class="empty"><h3>The first episode drops soon.</h3>'
                   '<p class="soft" style="margin-top:8px">A new message every morning. Start free and win tomorrow morning with us.</p>'
                   f'<a class="btn or" style="margin-top:18px" href="{rel}index.html#start" data-signup="blog index">Start free</a></div>')
    body = f"""<main>
<header class="band" style="padding-top:36px">
  <div class="wrap">
    <div class="kick">Win the morning. Win the day.</div>
    <h1>Every.Damn.Day</h1>
    <p class="lede">A short daily episode from Coach Jarvis Leverson on waking up early, owning your day, and building a five star life in health, wealth, and relationships.</p>
  </div>
</header>
<section class="band line" style="padding-top:36px">
  <div class="wrap">
    <div class="kick">Latest episodes</div>
    {listing}
  </div>
</section>
</main>"""
    ld = [{"@context": "https://schema.org", "@type": "Blog", "name": BLOG_NAME, "description": BLOG_DESC, "url": DOMAIN + "/blog/",
           "author": {"@type": "Person", "name": AUTHOR},
           "blogPost": [{"@type": "BlogPosting", "headline": p["title"], "url": f"{DOMAIN}/blog/{p['slug']}/", "datePublished": iso(p["date"])} for p in posts[:20]]}]
    return page(rel, "Every.Damn.Day: Daily Morning Motivation with Jarvis Leverson | Morning Hero", BLOG_DESC, DOMAIN + "/blog/", body, jsonld=ld)

def feed(posts):
    items = "".join(f"""<item><title>{esc(p['title'])}</title><link>{DOMAIN}/blog/{p['slug']}/</link><guid>{DOMAIN}/blog/{p['slug']}/</guid>
<pubDate>{datetime.datetime.combine(p['date'], datetime.time(13)).strftime('%a, %d %b %Y %H:%M:%S +0000')}</pubDate><description>{esc(p['description'])}</description></item>
""" for p in posts[:30])
    return f"""<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel><title>{BLOG_NAME} | Morning Hero</title><link>{DOMAIN}/blog/</link><description>{esc(BLOG_DESC)}</description><language>en-us</language>
{items}</channel></rss>
"""

PODCAST_EMAIL = "jarvis@themorninghero.com"
PODCAST_TITLE = "Every.Damn.Day with Jarvis Leverson | The Morning Hero"
PODCAST_DESC = """Win the morning. Win the day. Every.Damn.Day.

I burned out and lost almost everything. What brought me back was one intentional morning, repeated every single day.

Each short daily episode gives you one idea, habit, or challenge to put to work today to boost your health, grow your wealth, and strengthen your relationships. No fluff. Just the one thing that makes today better.

I'm Jarvis Leverson, The Morning Hero, a peak performance coach who has helped over 2,400 entrepreneurs and sales pros win their day.

New episodes every morning. Start free at themorninghero.com/pod"""

def archive_items():
    """Episodes moved from Spotify for Creators. blog/podcast-archive.json holds a list, newest first, of
    title, description (html), guid, pubdate (RFC 822), audio, audio_bytes, duration (seconds).
    Keep each original guid so apps do not show the episode twice."""
    return "".join(f"""<item>
<title>{esc(e['title'])}</title>
<description>{esc(e['description'])}</description>
<link>{DOMAIN}/blog/</link>
<guid isPermaLink="false">{esc(e['guid'])}</guid>
<pubDate>{esc(e['pubdate'])}</pubDate>
<enclosure url="{esc(e['audio'])}" length="{int(e['audio_bytes'])}" type="audio/mpeg"/>
<itunes:duration>{int(e['duration'])}</itunes:duration>
<itunes:episodeType>full</itunes:episodeType>
<itunes:explicit>false</itunes:explicit>
</item>
""" for e in archive())

def podcast(posts):
    eps = [p for p in posts if p.get("audio")]
    items = "".join(f"""<item>
<title>{esc(p['title'])}</title>
<description><![CDATA[<p>{esc(p['description'])}</p><p>Read the full episode: <a href="{DOMAIN}/blog/{p['slug']}/">{DOMAIN}/blog/{p['slug']}/</a></p>]]></description>
<link>{DOMAIN}/blog/{p['slug']}/</link>
<guid isPermaLink="false">every-damn-day-{p['slug']}</guid>
<pubDate>{datetime.datetime.combine(p['date'], datetime.time(13)).strftime('%a, %d %b %Y %H:%M:%S +0000')}</pubDate>
<enclosure url="{esc(p['audio'])}" length="{int(p.get('audio_bytes') or 0)}" type="audio/mpeg"/>
<itunes:duration>{int(p.get('duration') or 0)}</itunes:duration>
<itunes:episodeType>full</itunes:episodeType>
<itunes:explicit>false</itunes:explicit>
</item>
""" for p in eps)
    return f"""<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:content="http://purl.org/rss/1.0/modules/content/">
<channel>
<title>{esc(PODCAST_TITLE)}</title>
<link>{DOMAIN}/blog/</link>
<atom:link href="{DOMAIN}/podcast.xml" rel="self" type="application/rss+xml"/>
<language>en-us</language>
<copyright>© Morning Hero</copyright>
<description>{esc(PODCAST_DESC)}</description>
<itunes:summary>{esc(PODCAST_DESC)}</itunes:summary>
<itunes:author>{AUTHOR}</itunes:author>
<itunes:owner><itunes:name>{AUTHOR}</itunes:name><itunes:email>{PODCAST_EMAIL}</itunes:email></itunes:owner>
<itunes:image href="{DOMAIN}/img/every-damn-day-cover.jpg"/>
<image><url>{DOMAIN}/img/every-damn-day-cover.jpg</url><title>{esc(PODCAST_TITLE)}</title><link>{DOMAIN}/blog/</link></image>
<itunes:category text="Education"><itunes:category text="Self-Improvement"/></itunes:category>
<itunes:category text="Health &amp; Fitness"/>
<itunes:explicit>false</itunes:explicit>
<itunes:type>episodic</itunes:type>
{items}{archive_items()}</channel>
</rss>
"""

def sitemap(site, posts):
    urls = [(DOMAIN + "/", None)]
    for f in sorted(site.glob("*.html")):
        if f.name != "index.html": urls.append((f"{DOMAIN}/{f.name}", None))
    newest = posts[0]["date"].isoformat() if posts else None
    urls.append((DOMAIN + "/blog/", newest))
    urls += [(f"{DOMAIN}/blog/{p['slug']}/", p["date"].isoformat()) for p in posts]
    rows = "".join(f"<url><loc>{u}</loc>{f'<lastmod>{d}</lastmod>' if d else ''}</url>\n" for u, d in urls)
    return f'<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n{rows}</urlset>\n'

def build(site, include_drafts):
    posts = load_posts(include_drafts)
    blog = site / "blog"
    if blog.exists(): shutil.rmtree(blog)
    blog.mkdir()
    for p in posts:
        (blog / p["slug"]).mkdir()
        (blog / p["slug"] / "index.html").write_text(post_page(p, posts))
    (blog / "index.html").write_text(index_page(posts))
    live = [p for p in posts if not p["draft"]]
    (blog / "feed.xml").write_text(feed(live))
    (site / "sitemap.xml").write_text(sitemap(site, live))
    (site / "podcast.xml").write_text(podcast(live))
    (site / "robots.txt").write_text(f"User-agent: *\nAllow: /\nDisallow: /command/\nDisallow: /demo/\n\nSitemap: {DOMAIN}/sitemap.xml\n")
    print(f"built {len(posts)} post(s) into {site}")

if __name__ == "__main__":
    if len(sys.argv) == 3 and sys.argv[1] == "--drafts":
        out = Path(sys.argv[2])
        if out.exists(): shutil.rmtree(out)
        shutil.copytree(ROOT / "site", out)
        build(out, True)
    else:
        build(ROOT / "site", False)
