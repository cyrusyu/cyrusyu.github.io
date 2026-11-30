"""Claude reads the transcript and drafts everything you would otherwise write by hand:
which moments become Shorts, per-platform captions, long-form title/description/chapters,
and sponsor pitches. Nothing here publishes; it only fills the review queue."""
from __future__ import annotations

import json

import anthropic

from .transcribe import as_timestamped_text

PLAN_SCHEMA = {
    "type": "object",
    "additionalProperties": False,
    "required": ["topics", "shorts", "long_form"],
    "properties": {
        "topics": {"type": "array", "items": {"type": "string"}},
        "shorts": {
            "type": "array",
            "items": {
                "type": "object",
                "additionalProperties": False,
                "required": ["start", "end", "hook", "youtube_title", "description",
                             "instagram_caption", "tiktok_caption", "hashtags", "why"],
                "properties": {
                    "start": {"type": "number"},
                    "end": {"type": "number"},
                    "hook": {"type": "string"},
                    "youtube_title": {"type": "string"},
                    "description": {"type": "string"},
                    "instagram_caption": {"type": "string"},
                    "tiktok_caption": {"type": "string"},
                    "hashtags": {"type": "array", "items": {"type": "string"}},
                    "why": {"type": "string"},
                },
            },
        },
        "long_form": {
            "type": "object",
            "additionalProperties": False,
            "required": ["titles", "description", "chapters", "tags", "thumbnail_text"],
            "properties": {
                "titles": {"type": "array", "items": {"type": "string"}},
                "description": {"type": "string"},
                "chapters": {
                    "type": "array",
                    "items": {
                        "type": "object",
                        "additionalProperties": False,
                        "required": ["t", "label"],
                        "properties": {"t": {"type": "number"}, "label": {"type": "string"}},
                    },
                },
                "tags": {"type": "array", "items": {"type": "string"}},
                "thumbnail_text": {"type": "string"},
            },
        },
    },
}

PITCH_SCHEMA = {
    "type": "object",
    "additionalProperties": False,
    "required": ["subject", "body"],
    "properties": {"subject": {"type": "string"}, "body": {"type": "string"}},
}

SYSTEM = """You are the producer for a small engineering YouTube channel that documents real builds.
You turn one recorded build video into posts. The creator reviews every draft before anything goes out.

Rules that protect the channel's monetization and reputation:
- Every clip must be a real moment from the transcript: use its timestamps, never invent content.
- A Short must stand on its own: a clear hook in the first 2 seconds, one idea, a payoff.
- Titles and captions must be things the footage actually shows. No fake urgency, no claims the video can't back up.
- Write in the channel's voice. Vary structure between clips; never produce templated, interchangeable captions.
- Hashtags: 3-5 specific ones, no generic spam (#fyp, #viral)."""


def _client() -> anthropic.Anthropic:
    return anthropic.Anthropic()


def _ask(cfg, prompt: str, schema: dict, max_tokens: int = 16000) -> dict:
    """One structured-output call. Fallbacks are on so a classifier false positive
    (engineering talk about motors, blades, batteries...) reruns on another model instead of failing."""
    response = _client().beta.messages.create(
        model=cfg.get("claude.model", "claude-opus-5-5"),
        max_tokens=max_tokens,
        system=SYSTEM,
        betas=["server-side-fallback-2026-07-01"],
        fallbacks="default",
        output_config={"effort": cfg.get("claude.effort", "medium"),
                       "format": {"type": "json_schema", "schema": schema}},
        messages=[{"role": "user", "content": prompt}],
    )
    if response.stop_reason == "refusal":
        raise RuntimeError("Claude declined this request; review the source video manually.")
    if response.stop_reason == "max_tokens":
        raise RuntimeError("Plan was cut off at max_tokens; raise it or shorten the transcript.")
    text = next(b.text for b in response.content if b.type == "text")
    return json.loads(text)


def plan_video(cfg, transcript: dict, notes: str = "", is_long_form: bool = True) -> dict:
    n = cfg.get("shorts.per_video", 4)
    lo, hi = cfg.get("shorts.min_seconds", 20), cfg.get("shorts.max_seconds", 58)
    prompt = f"""Channel: {cfg.get('channel.name')}
Niche: {cfg.get('channel.niche')}
Voice: {cfg.get('channel.voice')}
Video length: {transcript['duration']:.0f} s
{'This is the finished long-form video.' if is_long_form else 'This is raw build footage; only Shorts will be posted from it, but still fill long_form as a draft for a later video.'}

Creator's notes about this build:
{notes or '(none)'}

Transcript with timestamps in seconds:
{as_timestamped_text(transcript)}

Propose up to {n} Shorts, each {lo}-{hi} seconds, starting and ending on sentence boundaries from the
transcript. Order them best first and say in `why` what makes each one work.
For long_form: 3 title options (under 70 characters), a description whose first two lines work in
search results, chapters starting at t=0, 8-15 tags, and 2-4 words of thumbnail text.
List the build's topics (e.g. robotics, pcb, 3d printing, cad) for sponsor matching."""
    plan = _ask(cfg, prompt, PLAN_SCHEMA)
    plan["shorts"] = [s for s in (clamp_clip(s, transcript, lo, hi) for s in plan["shorts"]) if s]
    return plan


def clamp_clip(clip: dict, transcript: dict, lo: float, hi: float) -> dict | None:
    """Snap a proposed clip to segment boundaries and the length limits; drop it if it can't fit."""
    segs = transcript["segments"]
    if not segs:
        return None
    start = min(segs, key=lambda s: abs(s["start"] - clip["start"]))["start"]
    ends = [s["end"] for s in segs if lo <= s["end"] - start <= hi]
    if not ends:
        return None
    end = min(ends, key=lambda e: abs(e - clip["end"]))
    return {**clip, "start": start, "end": end}


def draft_pitch(cfg, sponsor: dict, plan: dict, video_title: str) -> dict:
    prompt = f"""Draft a short sponsorship pitch email from {cfg.get('sponsors.your_name')} to {sponsor['brand']}.

Channel: {cfg.get('channel.name')} - {cfg.get('channel.niche')}
Upcoming / latest build video: {video_title}
Build topics: {', '.join(plan.get('topics', []))}
Media kit: {cfg.get('sponsors.media_kit_url') or '(none yet: offer to send stats on request)'}
Notes on this brand: {sponsor.get('notes', '')}

Under 150 words. Lead with why their product fits this specific build, and how it would appear on
screen (in use, not a read ad). Ask for a paid integration, and mention product-only as a fallback.
Do not invent audience numbers. Sign off with the creator's name."""
    return _ask(cfg, prompt, PITCH_SCHEMA, max_tokens=4000)


def matching_sponsors(sponsors: list[dict], topics: list[str]) -> list[dict]:
    wanted = [t.lower() for t in topics]

    def fits(s):  # "pcb" matches "pcb design", "3d printing" matches "3d printing"
        return any(f.lower() in t or t in f.lower() for f in s.get("fits", []) for t in wanted)

    return [s for s in sponsors if fits(s)]
