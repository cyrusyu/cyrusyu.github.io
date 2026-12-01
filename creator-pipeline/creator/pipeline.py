"""Glue: footage -> drafts in the queue; approved drafts -> platforms."""
from __future__ import annotations

import re
import shutil
import time
from datetime import datetime
from email.message import EmailMessage
from pathlib import Path
from zoneinfo import ZoneInfo

import yaml

from . import plan as planner
from . import render, schedule, transcribe
from .queue import APPROVED, FAILED, PENDING, PUBLISHED, SCHEDULED, Queue

VIDEO_EXT = {".mp4", ".mov", ".mkv", ".m4v"}
MAX_ATTEMPTS = 3


def slugify(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")[:48] or "video"


def ingest(cfg, video: Path, notes: str = "", long_form: bool = True, log=print) -> list[dict]:
    """Transcribe, plan, render. Leaves drafts in the queue; publishes nothing."""
    d = cfg.dirs()
    queue = Queue(d["queue"])
    work = d["work"] / slugify(video.stem)
    work.mkdir(parents=True, exist_ok=True)

    log(f"[{video.name}] transcribing")
    tr = transcribe.transcribe(video, work / "transcript.json",
                               cfg.get("transcribe.model", "small.en"), cfg.get("transcribe.device", "auto"))
    log(f"[{video.name}] planning with Claude")
    plan = planner.plan_video(cfg, tr, notes, is_long_form=long_form)
    (work / "plan.yaml").write_text(yaml.safe_dump(plan, sort_keys=False, allow_unicode=True))

    items = []
    for n, clip in enumerate(plan["shorts"], 1):
        out = work / f"short_{n}.mp4"
        log(f"[{video.name}] rendering short {n} ({clip['start']:.0f}-{clip['end']:.0f}s)")
        render.render_short(video, tr, clip["start"], clip["end"], out, cfg.get("shorts.caption_font", "Inter"))
        tags = [h.lstrip("#") for h in clip["hashtags"]]
        items.append(queue.add({
            "kind": "short", "source": str(video), "file": str(out), "thumbnail": str(out.with_suffix(".jpg")),
            "title": clip["youtube_title"], "description": clip["description"] + "\n\n" + " ".join(clip["hashtags"]),
            "tags": tags, "captions": {"instagram": clip["instagram_caption"], "tiktok": clip["tiktok_caption"]},
            "start": clip["start"], "end": clip["end"], "why": clip["why"], "hook": clip["hook"],
        }))

    if long_form:
        lf = plan["long_form"]
        chapters = "\n".join(f"{int(c['t']) // 60}:{int(c['t']) % 60:02d} {c['label']}" for c in lf["chapters"])
        thumb = render.thumbnail(video, work / "long_thumb.jpg", at=min(30.0, tr["duration"] / 3))
        items.append(queue.add({
            "kind": "long", "source": str(video), "file": str(video), "thumbnail": str(thumb),
            "title": lf["titles"][0], "title_options": lf["titles"],
            "description": lf["description"] + ("\n\nChapters\n" + chapters if chapters else ""),
            "tags": lf["tags"], "thumbnail_text": lf["thumbnail_text"], "captions": {},
        }))
        items += draft_pitches(cfg, queue, plan, lf["titles"][0], log)
    log(f"[{video.name}] {len(items)} drafts waiting for review")
    return items


def draft_pitches(cfg, queue: Queue, plan: dict, title: str, log=print) -> list[dict]:
    f = cfg.path("sponsors.file", "sponsors.yaml")
    if not f.exists():
        return []
    sponsors = yaml.safe_load(f.read_text()) or []
    out = []
    for s in planner.matching_sponsors(sponsors, plan.get("topics", [])):
        log(f"drafting pitch to {s['brand']}")
        p = planner.draft_pitch(cfg, s, plan, title)
        out.append(queue.add({"kind": "pitch", "title": f"Pitch: {s['brand']}", "sponsor": s["brand"],
                              "to": s.get("contact", ""), "subject": p["subject"], "body": p["body"]}))
    return out


def series_dir(cfg) -> Path:
    return cfg.path("series.dir", "series/mile-zero")


def render_episode(cfg, spec_path: Path, log=print) -> dict:
    """MILE ZERO script -> rendered 3D episode -> review queue."""
    import json
    from .milezero import episode
    spec = json.loads(Path(spec_path).read_text())
    out = cfg.dirs()["work"] / "episodes" / f"{spec_path.stem}.mp4"
    episode.render(cfg, spec_path, out, log=log)
    tags = [h.lstrip("#") for h in spec.get("hashtags", [])]
    return Queue(cfg.dirs()["queue"]).add({
        "kind": "short", "source": str(spec_path), "file": str(out), "thumbnail": str(out.with_suffix(".jpg")),
        "title": spec["youtube_title"], "description": spec["description"] + "\n\n" + " ".join(spec.get("hashtags", [])),
        "tags": tags + ["mile zero", "animated series", "mystery"],
        "captions": {"instagram": spec["instagram_caption"] + "\n\n" + " ".join(spec.get("hashtags", [])),
                     "tiktok": spec["tiktok_caption"]},
        "why": f"MILE ZERO, customer #{spec['customer_no']:03d}: {spec['title']}",
    })


def scan_episodes(cfg, log=print) -> int:
    """Render every script in the series folder that hasn't been rendered yet."""
    folder = series_dir(cfg) / "episodes"
    if not folder.exists():
        return 0
    done = cfg.dirs()["work"] / "episodes"
    done.mkdir(parents=True, exist_ok=True)
    count = 0
    for spec in sorted(folder.glob("*.json")):
        if (done / f"{spec.stem}.mp4").exists() or (done / f"{spec.stem}.error.txt").exists():
            continue  # delete the .error.txt after fixing the script to retry
        try:
            render_episode(cfg, spec, log)
            count += 1
        except Exception as e:
            log(f"[{spec.name}] FAILED: {e}")
            (done / f"{spec.stem}.error.txt").write_text(str(e))
    return count


def scan_inbox(cfg, log=print) -> int:
    """Ingest every finished file in inbox/. Name a file *.raw.mp4 for raw footage (Shorts only).
    A same-named .md or .txt next to the video is passed to Claude as your build notes."""
    d = cfg.dirs()
    count = 0
    for video in sorted(p for p in d["inbox"].iterdir() if p.suffix.lower() in VIDEO_EXT):
        size = video.stat().st_size
        time.sleep(2)
        if video.stat().st_size != size:
            continue  # still copying
        notes = ""
        for ext in (".md", ".txt"):
            n = video.with_suffix(ext)
            if n.exists():
                notes = n.read_text()
                shutil.move(str(n), d["processed"] / n.name)
        dest = d["processed"] / video.name
        shutil.move(str(video), dest)
        try:
            ingest(cfg, dest, notes, long_form=".raw" not in video.name.lower(), log=log)
        except Exception as e:
            log(f"[{video.name}] FAILED: {e}  (file kept in processed/; rerun with: creator ingest {dest})")
        count += 1
    return count


def approve(cfg, queue: Queue, item_id: str, edits: dict | None = None) -> dict:
    item = queue.get(item_id)
    if item["status"] != PENDING:
        return item
    for key in ("title", "description", "subject", "body", "to"):
        if edits and key in edits:
            item[key] = edits[key]
    if edits and "captions" in edits:
        item["captions"].update(edits["captions"])
    if item["kind"] != "pitch":
        taken = {i.get("publish_at") for i in queue.all() if i.get("publish_at")}
        item["publish_at"] = schedule.next_slot(cfg, taken, item["kind"]).isoformat()
    item["status"] = APPROVED
    queue.save(item)
    return item


def _targets(cfg, item: dict) -> list[str]:
    if item["kind"] == "pitch":
        return ["email"]
    names = ["youtube"] if item["kind"] == "long" else ["youtube", "instagram", "tiktok"]
    return [n for n in names if cfg.get(f"platforms.{n}.enabled", False)]


def _write_eml(cfg, ready: Path, item: dict) -> dict:
    msg = EmailMessage()
    msg["To"] = item.get("to", "")
    msg["From"] = cfg.get("sponsors.your_email", "")
    msg["Subject"] = item["subject"]
    msg["X-Unsent"] = "1"  # mail apps open this as an editable draft
    msg.set_content(item["body"])
    folder = ready / "emails"
    folder.mkdir(parents=True, exist_ok=True)
    path = folder / f"{slugify(item['sponsor'])}_{item['id']}.eml"
    path.write_bytes(bytes(msg))
    return {"file": str(path)}


def publish_due(cfg, now: datetime | None = None, log=print) -> None:
    """Push approved items out. Safe to run repeatedly (cron/launchd every few minutes)."""
    d = cfg.dirs()
    queue = Queue(d["queue"])
    tz = ZoneInfo(cfg.get("schedule.timezone", "America/Toronto"))
    now = now or datetime.now(tz)
    for item in queue.all():
        if item["status"] not in (APPROVED, SCHEDULED):
            continue
        when = datetime.fromisoformat(item["publish_at"]) if item.get("publish_at") else now
        errors = item.setdefault("errors", {})
        for target in _targets(cfg, item):
            if target in item["results"] or len(errors.get(target, [])) >= MAX_ATTEMPTS:
                continue
            try:
                if target == "email":
                    result = _write_eml(cfg, d["ready"], item)
                elif target == "youtube":  # upload early; YouTube releases it at publish_at
                    from .publish import youtube
                    result = youtube.upload(cfg, item, Path(item["file"]), when.isoformat())
                elif target == "tiktok":
                    from .publish import tiktok
                    result = tiktok.handoff(d["ready"], item, Path(item["file"]), when.isoformat())
                elif target == "instagram":
                    if now < when:
                        continue  # the IG API has no scheduling, so wait for the slot
                    from .publish import instagram
                    base = cfg.get("platforms.instagram.public_base_url", "").rstrip("/")
                    rel = Path(item["file"]).relative_to(d["work"]).as_posix()
                    result = instagram.publish(cfg, item, f"{base}/{rel}")
                item["results"][target] = result
                log(f"{item['kind']} {item['id']} -> {target}: {result}")
            except Exception as e:
                errors.setdefault(target, []).append(f"{datetime.now(tz).isoformat()} {e}")
                log(f"{item['kind']} {item['id']} -> {target} failed: {e}")
        targets = _targets(cfg, item)
        if all(t in item["results"] for t in targets):
            item["status"] = PUBLISHED
        elif any(len(errors.get(t, [])) >= MAX_ATTEMPTS for t in targets):
            item["status"] = FAILED
        else:
            item["status"] = SCHEDULED
        queue.save(item)
