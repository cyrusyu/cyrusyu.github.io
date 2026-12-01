"""creator <command>

  run                 everything, unattended: watch inbox/, review page, publisher (leave it running)
  review              just the review page (http://127.0.0.1:8765)
  ingest VIDEO        process one file now  [--notes notes.md] [--raw  (Shorts only)]
  publish             push approved items whose time has come (cron-safe)
  status              counts per status, and anything that failed
  youtube-login       one-time OAuth for your channel
  setup-voices        download the free voice model (one time, ~120 MB)
  draft-episodes      Claude writes the next MILE ZERO scripts  [--count 3] [--ideas "..."]
  render-episodes     render new scripts (or one: render-episodes series/mile-zero/episodes/040-x.json)
"""
from __future__ import annotations

import argparse
import threading
import time
import webbrowser
from collections import Counter
from pathlib import Path

from . import config, pipeline, review
from .queue import FAILED, Queue


def main() -> None:
    ap = argparse.ArgumentParser(prog="creator", description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("command", choices=["run", "review", "ingest", "publish", "status", "youtube-login",
                                           "draft-episodes", "render-episodes", "setup-voices"])
    ap.add_argument("video", nargs="?")
    ap.add_argument("--config", default="config.yaml")
    ap.add_argument("--notes")
    ap.add_argument("--raw", action="store_true", help="raw footage: Shorts only, no long-form upload")
    ap.add_argument("--port", type=int, default=8765)
    ap.add_argument("--count", type=int, default=3)
    ap.add_argument("--ideas", default="")
    ap.add_argument("--no-browser", action="store_true")
    a = ap.parse_args()
    cfg = config.load(a.config)

    if a.command == "ingest":
        if not a.video:
            ap.error("ingest needs a VIDEO path")
        notes = Path(a.notes).read_text() if a.notes else ""
        pipeline.ingest(cfg, Path(a.video).resolve(), notes, long_form=not a.raw)
    elif a.command == "setup-voices":
        from .milezero import voices
        voices.download(cfg.path("voices.model_dir", "models"))
        print("voice model ready")
    elif a.command == "draft-episodes":
        from .milezero import writer
        for p in writer.draft(cfg, pipeline.series_dir(cfg), a.count, a.ideas):
            print(f"wrote {p}")
    elif a.command == "render-episodes":
        if a.video:
            pipeline.render_episode(cfg, Path(a.video).resolve())
        else:
            print(f"{pipeline.scan_episodes(cfg)} episode(s) rendered into the review queue")
    elif a.command == "publish":
        pipeline.publish_due(cfg)
    elif a.command == "status":
        items = Queue(cfg.dirs()["queue"]).all()
        print(dict(Counter(i["status"] for i in items)) or "queue is empty")
        for i in items:
            if i["status"] == FAILED or i.get("errors"):
                print(f"  {i['id']} {i['kind']} {i['title'][:50]!r}: {i.get('errors')}")
    elif a.command == "youtube-login":
        from .publish import youtube
        youtube.login(cfg)
    else:
        server = review.serve(cfg, a.port)
        url = f"http://127.0.0.1:{a.port}"
        print(f"Review page: {url}")
        if not a.no_browser:
            webbrowser.open(url)
        if a.command == "review":
            server.serve_forever()
            return
        threading.Thread(target=server.serve_forever, daemon=True).start()
        print(f"Watching {cfg.dirs()['inbox']} ... Ctrl+C to stop")
        while True:
            try:
                pipeline.scan_inbox(cfg)
                pipeline.scan_episodes(cfg)
                pipeline.publish_due(cfg)
            except Exception as e:  # keep the loop alive; the item records its own errors
                print(f"loop error: {e}")
            time.sleep(60)


if __name__ == "__main__":
    main()
