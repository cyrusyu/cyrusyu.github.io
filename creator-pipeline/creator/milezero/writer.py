"""Claude writes the next MILE ZERO episodes from the series bible.
One call writes several episodes at low effort (a few cents total). Free alternative: paste the bible
and the last episode into Claude chat and ask for the next JSON file."""
from __future__ import annotations

import json
import re
from pathlib import Path

from .. import plan as planner
from . import episode

CUSTOMER_VOICES = ["af_heart", "af_bella", "af_nicole", "af_kore", "af_sarah", "af_sky", "af_nova", "am_adam",
                   "am_echo", "am_eric", "am_liam", "am_michael", "am_onyx", "am_puck", "bf_emma", "bf_isabella",
                   "bf_lily", "bm_daniel", "bm_lewis", "bm_fable"]
ITEMS = ["hourglass", "envelope", "map", "key", "box"]

FORMAT = f"""Episode format (JSON the renderer reads):
- customer: name (one word, caps), voice (one of {CUSTOMER_VOICES}), arrives (car | walk | truck; truck is
  only DOT), colours for outfit/pants/skin/hair (hex), hat (none | cap | beanie | hood | trucker), car colour.
- item: shape (one of {ITEMS}), colour (hex), slot (A1-D3; A0 is never for sale).
- beats, in order. kind=say: who (MACHINE or the customer's name), text, shot, face (machine only:
  talk | smile | suspicious | glitch | neutral). kind=event: event, shot, parallel. kind=pause: seconds.
  Events: {sorted(episode.EVENTS)}.
  Shots: {sorted(episode.SHOTS)}.
- The first beat is always event=arrive, parallel=true, shot=establish, and the machine speaks next (the hook).
- Every episode has coin_show, pay, dispense (in that order), then pickup or use_item.
- Use "customer" or "screen" shots for dialogue, "hand" for coin_show, "slot" for pay, "tray" for dispense.
- 9-13 spoken lines; the total should land at 35-55 seconds.
- Machine line "Not yet." gets big=true (only when someone asks about A0)."""

BEAT = {"type": "object", "additionalProperties": False,
        "required": ["kind", "who", "text", "event", "shot", "face", "parallel", "seconds", "big"],
        "properties": {"kind": {"type": "string", "enum": ["say", "event", "pause"]}, "who": {"type": "string"},
                       "text": {"type": "string"}, "event": {"type": "string"}, "shot": {"type": "string"},
                       "face": {"type": "string"}, "parallel": {"type": "boolean"}, "seconds": {"type": "number"},
                       "big": {"type": "boolean"}}}
CUSTOMER = {"type": "object", "additionalProperties": False,
            "required": ["name", "voice", "arrives", "outfit", "pants", "skin", "hair", "hat", "car"],
            "properties": {k: {"type": "string"} for k in
                           ["name", "voice", "arrives", "outfit", "pants", "skin", "hair", "hat", "car"]}}
EP = {"type": "object", "additionalProperties": False,
      "required": ["title", "customer", "item_shape", "item_color", "item_slot", "beats", "youtube_title",
                   "description", "instagram_caption", "tiktok_caption"],
      "properties": {"title": {"type": "string"}, "customer": CUSTOMER, "item_shape": {"type": "string"},
                     "item_color": {"type": "string"}, "item_slot": {"type": "string"},
                     "beats": {"type": "array", "items": BEAT}, "youtube_title": {"type": "string"},
                     "description": {"type": "string"}, "instagram_caption": {"type": "string"},
                     "tiktok_caption": {"type": "string"}}}
SCHEMA = {"type": "object", "additionalProperties": False, "required": ["episodes"],
          "properties": {"episodes": {"type": "array", "items": EP}}}


def slug(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")[:40] or "episode"


def to_spec(ep: dict, number: int) -> dict:
    beats = []
    for b in ep["beats"]:
        if b["kind"] == "say":
            beat = {"say": b["who"].upper(), "text": b["text"]}
            if b["face"] and b["who"].upper() == "MACHINE":
                beat["face"] = b["face"]
            if b["big"]:
                beat["big"] = True
        elif b["kind"] == "event":
            beat = {"event": b["event"]}
            if b["parallel"]:
                beat["parallel"] = True
        else:
            beat = {"pause": max(0.2, min(3.0, b["seconds"]))}
        if b["shot"]:
            beat["shot"] = b["shot"]
        beats.append(beat)
    cust = dict(ep["customer"], name=ep["customer"]["name"].upper())
    if cust["arrives"] == "truck" and cust["name"] != "DOT":
        cust["arrives"] = "car"
    return {"series": "MILE ZERO", "customer_no": number, "title": ep["title"], "customer": cust,
            "item": {"shape": ep["item_shape"], "color": ep["item_color"], "slot": ep["item_slot"]},
            "beats": beats, "youtube_title": ep["youtube_title"], "description": ep["description"],
            "instagram_caption": ep["instagram_caption"], "tiktok_caption": ep["tiktok_caption"],
            "hashtags": ["#milezero", "#story", "#mystery", "#animation"]}


def draft(cfg, series_dir: Path, count: int = 3, ideas: str = "", log=print) -> list[Path]:
    eps_dir = series_dir / "episodes"
    eps_dir.mkdir(parents=True, exist_ok=True)
    made = [json.loads(p.read_text()) for p in sorted(eps_dir.glob("*.json"))]
    last = max([e["customer_no"] for e in made], default=36)
    recap = "\n".join(
        f"- #{e['customer_no']:03d} {e['title']}: {e['customer']['name']} bought {e['item']['shape']}. "
        f"Ending: {[b for b in e['beats'] if 'say' in b][-1]['text']}" for e in made[-12:]) or "(none yet)"
    example = json.dumps(made[-1], ensure_ascii=False) if made else ""
    prompt = f"""{(series_dir / 'bible.md').read_text()}

{FORMAT}

Episodes so far (most recent last):
{recap}

The most recent episode in full, for format and tone:
{example}

Write the next {count} episodes: customers #{last + 1:03d} to #{last + count:03d}. Each must follow the bible's
writing rules, advance the season arc a little, and end on a line people will argue about in the comments.
{('Ideas from the creator: ' + ideas) if ideas else ''}"""
    out = planner._ask(cfg, prompt, SCHEMA, max_tokens=16000)
    paths = []
    n = last
    for ep in out["episodes"][:count]:
        spec = to_spec(ep, n + 1)
        try:
            episode.validate(spec)
        except episode.SpecError as e:
            log(f"skipped a drafted episode: {e}")
            continue
        n += 1
        path = eps_dir / f"{n:03d}-{slug(ep['title'])}.json"
        path.write_text(json.dumps(spec, indent=2, ensure_ascii=False))
        paths.append(path)
    return paths
