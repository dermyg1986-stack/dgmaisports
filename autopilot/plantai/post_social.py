#!/usr/bin/env python3
"""Publish today's Facebook + Instagram post for PAI.

Picks today's entry from every social/*.json calendar ("posts" list with a "date"),
image = https://www.plantai.uk/social-img/<date>.jpg (rendered + deployed earlier in the run).

Routes (any that are configured):
  Meta Graph API  META_PAGE_ID + META_PAGE_TOKEN (Facebook Page photo post)
                  META_IG_USER_ID (Instagram Business account, same token)
  Webhook         SOCIAL_WEBHOOK_URL (Zapier / Make / Buffer) gets the JSON payload

Nothing configured -> prints the post and exits 0 (copy is still in social/ for manual posting).
Each date is posted once; history in social/posted.json.
Usage: python3 autopilot/plantai/post_social.py [--date YYYY-MM-DD] [--dry-run]
"""
import json
import os
import sys
import time
import urllib.parse
import urllib.request
from datetime import date
from pathlib import Path

HERE = Path(__file__).resolve().parent
SOCIAL = HERE / "social"
SITE = json.loads((HERE / "config.json").read_text(encoding="utf-8"))["site"]
GRAPH = "https://graph.facebook.com/" + os.environ.get("META_GRAPH_VERSION", "v23.0")
POSTED = SOCIAL / "posted.json"


def todays_post(day):
    for f in sorted(SOCIAL.glob("*.json")):
        if f.name == "posted.json":
            continue
        try:
            data = json.loads(f.read_text(encoding="utf-8"))
        except ValueError:
            continue
        for p in data.get("posts", []) if isinstance(data, dict) else []:
            if p.get("date") == day:
                return p
    return None


def call(url, params):
    body = urllib.parse.urlencode(params).encode()
    with urllib.request.urlopen(urllib.request.Request(url, data=body), timeout=60) as r:
        return json.loads(r.read())


def image_live(url):
    for _ in range(10):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, method="HEAD"), timeout=20) as r:
                if r.status == 200:
                    return True
        except Exception:  # noqa: BLE001
            pass
        time.sleep(15)
    return False


def main():
    day = sys.argv[sys.argv.index("--date") + 1] if "--date" in sys.argv else date.today().isoformat()
    dry = "--dry-run" in sys.argv
    posted = json.loads(POSTED.read_text()) if POSTED.exists() else {}
    if day in posted and not dry:
        print(f"{day} already posted: {posted[day]}")
        return
    p = todays_post(day)
    if not p:
        print(f"no social post scheduled for {day}")
        return
    img = f"{SITE}/social-img/{day}.jpg"
    print(f"--- {day} {p.get('theme', '')}\nimage: {img}\n\nFACEBOOK:\n{p['facebook']}\n\nINSTAGRAM:\n{p['instagram']}\n")
    if dry:
        return

    page_id, token, ig = (os.environ.get(k) for k in ("META_PAGE_ID", "META_PAGE_TOKEN", "META_IG_USER_ID"))
    hook = os.environ.get("SOCIAL_WEBHOOK_URL")
    if not (token or hook):
        print("No META_PAGE_TOKEN or SOCIAL_WEBHOOK_URL set: post manually from autopilot/plantai/social/.")
        return
    if not image_live(img):
        sys.exit(f"image not reachable yet: {img}")

    result, failed = {}, []
    if token and page_id:
        try:
            r = call(f"{GRAPH}/{page_id}/photos", {"url": img, "caption": p["facebook"], "access_token": token})
            result["facebook"] = r.get("post_id") or r.get("id")
        except Exception as e:  # noqa: BLE001
            failed.append(f"facebook: {e}")
    if token and ig:
        try:
            c = call(f"{GRAPH}/{ig}/media", {"image_url": img, "caption": p["instagram"], "access_token": token})
            for _ in range(12):  # wait for the container to finish processing
                with urllib.request.urlopen(f"{GRAPH}/{c['id']}?fields=status_code&access_token={token}", timeout=30) as r:
                    if json.loads(r.read()).get("status_code") == "FINISHED":
                        break
                time.sleep(10)
            r = call(f"{GRAPH}/{ig}/media_publish", {"creation_id": c["id"], "access_token": token})
            result["instagram"] = r.get("id")
        except Exception as e:  # noqa: BLE001
            failed.append(f"instagram: {e}")
    if hook:
        try:
            payload = json.dumps({"date": day, "image_url": img, **{k: p[k] for k in ("facebook", "instagram")},
                                  "link": p.get("link", SITE)}).encode()
            urllib.request.urlopen(urllib.request.Request(hook, data=payload, headers={"Content-Type": "application/json"}),
                                   timeout=30)
            result["webhook"] = "sent"
        except Exception as e:  # noqa: BLE001
            failed.append(f"webhook: {e}")

    if result:
        posted[day] = result
        POSTED.write_text(json.dumps(posted, indent=2), encoding="utf-8")
    print("posted:", result)
    if failed:
        sys.exit("FAILED " + "; ".join(failed))


if __name__ == "__main__":
    main()
