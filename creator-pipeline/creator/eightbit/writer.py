"""Claude writes new PARTVILLE scripts. One small call writes several episodes (~$0.01 each).
Free alternative: ask Claude in chat or Claude Code to write a spec file in episodes/ by hand."""
from __future__ import annotations

import json
from pathlib import Path

from .. import plan as planner
from . import episode

CATALOGUE = """Mechanisms the renderer can animate (type: default cast; actions):
- gears: PINION, BULL GEAR; params teeth1, teeth2 (default 10, 20). Speed ratio = torque ratio = teeth2/teeth1.
- ratchet: RATCHET, PAWL. "reverse" makes the wheel lock against the pawl (shows LOCKED drama).
- slider_crank: PISTON, CRANK, ROD. show ["speed"] adds a piston-speed meter. "fire" adds combustion flashes.
- cam: CAM, FOLLOWER. The follower lifts a valve and a light turns on at full lift.
- belt: SMALL PULLEY, BIG PULLEY, BELT. "cross" crosses the belt (driven pulley reverses), "uncross" undoes it.
Actions for every type: drive, slow, fast, stop, reverse. params.names can rename the cast to fit a story
(e.g. gears as SPROCKET and CHAINRING), keeping the same physics."""

RULES = """PARTVILLE is an 8-bit town where every machine part is a resident with a personality that comes
from what it physically does. Format of every episode:
- hook: starts "IN THIS TOWN," and names one resident in *asterisks*; under 48 characters; makes people need the answer.
- 3-5 beats. Each beat's text is UNDER 60 characters, spoken by a cast member (say) or the narrator (say: "").
- The physics must be correct and specific (real ratios, real numbers). No vague claims.
- The final beat is the narrator connecting the mechanism to an everyday object the viewer owns or sees.
- Every episode needs a different joke and a different everyday payoff from the ones listed as already made.
- Platform copy: youtube_title (hook in sentence case + #engineering, under 90 chars), description (2-3 plain
  sentences explaining the mechanism, then a blank line and "PARTVILLE: an 8-bit town where every machine part
  is a resident."), instagram_caption (1-2 sentences + one emoji), tiktok_caption (short, lowercase, 3 hashtags)."""

BEAT = {"type": "object", "additionalProperties": False, "required": ["say", "text", "action", "label", "show"],
        "properties": {"say": {"type": "string"}, "text": {"type": "string"}, "action": {"type": "string"},
                       "label": {"type": "string"}, "show": {"type": "array", "items": {"type": "string"}}}}
EPISODE = {"type": "object", "additionalProperties": False,
           "required": ["slug", "hook", "mechanism_type", "names", "beats", "youtube_title", "description",
                        "instagram_caption", "tiktok_caption", "hashtags"],
           "properties": {"slug": {"type": "string"}, "hook": {"type": "string"},
                          "mechanism_type": {"type": "string", "enum": ["gears", "ratchet", "slider_crank", "cam", "belt"]},
                          "names": {"type": "array", "items": {"type": "string"}},
                          "beats": {"type": "array", "items": BEAT},
                          "youtube_title": {"type": "string"}, "description": {"type": "string"},
                          "instagram_caption": {"type": "string"}, "tiktok_caption": {"type": "string"},
                          "hashtags": {"type": "array", "items": {"type": "string"}}}}
SCHEMA = {"type": "object", "additionalProperties": False, "required": ["episodes"],
          "properties": {"episodes": {"type": "array", "items": EPISODE}}}


def existing(folder: Path) -> list[dict]:
    return [json.loads(p.read_text()) for p in sorted(folder.glob("*.json"))]


def draft(cfg, folder: Path, count: int = 3, ideas: str = "") -> list[Path]:
    folder.mkdir(parents=True, exist_ok=True)
    made = existing(folder)
    done = "\n".join(f"- ep {e['episode']}: {e['hook']} / payoff: {e['beats'][-1]['text']}" for e in made) or "(none)"
    prompt = f"""{RULES}

{CATALOGUE}

Already made:
{done}

Write {count} new episodes. {('Ideas from the creator: ' + ideas) if ideas else ''}
For `names`, give the cast names in the mechanism's default order (rename only if the story needs it)."""
    out = planner._ask(cfg, prompt, SCHEMA, max_tokens=8000)
    n = max([e["episode"] for e in made], default=0)
    paths = []
    for ep in out["episodes"][:count]:
        n += 1
        spec = {"episode": n, "slug": ep["slug"], "hook": ep["hook"],
                "mechanism": {"type": ep["mechanism_type"], "params": {"names": ep["names"]} if ep["names"] else {}},
                "beats": [_beat(b) for b in ep["beats"]],
                **{k: ep[k] for k in ("youtube_title", "description", "instagram_caption", "tiktok_caption", "hashtags")}}
        try:
            episode.validate(spec)
        except episode.SpecError as e:
            print(f"skipped a drafted episode ({e})")
            n -= 1
            continue
        path = folder / f"{n:02d}-{planner_slug(ep['slug'])}.json"
        path.write_text(json.dumps(spec, indent=2, ensure_ascii=False))
        paths.append(path)
    return paths


def _beat(b: dict) -> dict:
    beat = {"say": b["say"].strip().upper() or None, "text": b["text"], "action": b["action"] or "drive"}
    if b["label"]:
        beat["label"] = b["label"]
    if b["show"]:
        beat["show"] = b["show"]
    return beat


def planner_slug(s: str) -> str:
    import re
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")[:32] or "episode"
