"""Episode spec (a few hundred bytes of JSON) -> finished 1080x1920 MP4 with sound.

Spec shape (see episodes/*.json):
  {"episode": 1, "hook": "IN THIS TOWN, NOBODY TRUSTS THE *RATCHET*.",
   "mechanism": {"type": "ratchet", "params": {}},
   "beats": [{"say": "RATCHET", "text": "...", "action": "drive", "label": "", "show": []}, ...],
   "youtube_title": "...", "description": "...", "instagram_caption": "...", "tiktok_caption": "...",
   "hashtags": ["#engineering"]}
`say` is a cast member's name, or null for the narrator. Words in *asterisks* render highlighted."""
from __future__ import annotations

import json
import random
import subprocess
from dataclasses import dataclass
from pathlib import Path

from PIL import Image, ImageDraw

from . import audio
from . import palette as P
from .font import draw_text, text_width, wrap
from .mechanisms import REGISTRY, face

W, H, FPS, SCALE = 270, 480, 30, 4
SHOW = "PARTVILLE"
TYPE_CPS = 22          # typewriter speed, characters per second
BOX = (8, 314, 228, 396)  # dialog box; inside every platform's safe zone
CHARS = 17             # dialog characters per line at 2x


class SpecError(ValueError):
    pass


@dataclass
class Page:
    speaker: str | None
    lines: list[str]
    start: float
    typed: float  # seconds to type
    end: float
    action: str
    label: str
    show: set


def validate(spec: dict) -> None:
    if spec.get("mechanism", {}).get("type") not in REGISTRY:
        raise SpecError(f"mechanism.type must be one of {sorted(REGISTRY)}")
    if not spec.get("hook") or not spec.get("beats"):
        raise SpecError("spec needs a hook and at least one beat")
    cast = REGISTRY[spec["mechanism"]["type"]](spec["mechanism"].get("params", {})).cast
    for b in spec["beats"]:
        if not b.get("text"):
            raise SpecError(f"beat without text: {b}")
        if b.get("say") and b["say"] not in cast:
            raise SpecError(f"{b['say']!r} isn't in this mechanism's cast {sorted(cast)}")


def timeline(spec: dict) -> tuple[list[Page], float]:
    pages, t = [], 0.35
    for b in spec["beats"]:
        lines = wrap(b["text"].replace("*", ""), CHARS)
        for i in range(0, len(lines), 4):
            chunk = lines[i:i + 4]
            n = sum(len(x) for x in chunk)
            typed = n / TYPE_CPS
            hold = max(0.9, 0.55 + 0.03 * n)
            pages.append(Page(b.get("say"), chunk, t, typed, t + typed + hold, b.get("action", "drive"),
                              b.get("label", ""), set(b.get("show", []))))
            t += typed + hold
    return pages, t + 0.25


def backdrop(seed: int) -> Image.Image:
    rng = random.Random(seed)
    img = Image.new("RGB", (W, H), P.SKY0)
    d = ImageDraw.Draw(img)
    for i, y in enumerate(range(250, 410, 6)):  # banded 8-bit dusk near the horizon
        if i > 6 or i % (4 - i // 2 if i < 6 else 1) == 0:
            d.rectangle([0, y, W, y + 5], fill=P.SKY1)
    for _ in range(40):
        x, y = rng.randrange(W), rng.randrange(0, 260)
        d.point((x, y), fill=P.STAR)
    x = -4
    while x < W:  # skyline
        w, h = rng.randint(18, 34), rng.randint(40, 110)
        col = rng.choice([P.BLD0, P.BLD1])
        d.rectangle([x, 410 - h, x + w, 410], fill=col)
        for wy in range(410 - h + 5, 404, 8):
            for wx in range(x + 4, x + w - 4, 7):
                if rng.random() < 0.45:
                    d.rectangle([wx, wy, wx + 2, wy + 3], fill=P.WINDOW)
        x += w + rng.randint(0, 3)
    d.rectangle([0, 410, W, H], fill=P.GROUND)
    for gx in range(0, W, 8):
        d.rectangle([gx, 410, gx + 3, 412], fill=P.GROUND2)
    return img


def hook_lines(hook: str, max_chars: int = 18) -> list[str]:
    """Wrap while keeping *highlight* markers attached to their words."""
    words, lines, cur = hook.upper().split(), [], ""
    for w in words:
        plain_len = len((cur + " " + w).replace("*", "").strip())
        if cur and plain_len > max_chars:
            lines.append(cur)
            cur = w
        else:
            cur = f"{cur} {w}".strip()
    if cur:
        lines.append(cur)
    out = []
    open_hl = False
    for ln in lines:  # re-balance asterisks per line so highlighting never bleeds
        if open_hl:
            ln = "*" + ln
        open_hl = ln.count("*") % 2 == 1
        if open_hl:
            ln = ln + "*"
        out.append(ln)
    return out


def draw_line_hl(d, x, y, line, scale, base, hi):
    cx = x
    for i, part in enumerate(line.split("*")):
        if not part:
            continue
        draw_text(d, cx, y, part, hi if i % 2 else base, scale, shadow=P.INK)
        cx += len(part) * 6 * scale


def render(spec: dict, out: Path, log=print) -> Path:
    validate(spec)
    out.parent.mkdir(parents=True, exist_ok=True)
    mech = REGISTRY[spec["mechanism"]["type"]](spec["mechanism"].get("params", {}))
    pages, total = timeline(spec)
    seed = int(spec.get("episode", 1)) * 7919
    bg = backdrop(seed)
    track = audio.Track(total)
    audio.music(track, total, seed)
    pitch = {name: 0.8 + 0.25 * i for i, name in enumerate(mech.cast)}
    hook = hook_lines(spec["hook"])

    silent = out.with_suffix(".video.mp4")
    proc = subprocess.Popen(["ffmpeg", "-y", "-loglevel", "error",
                             "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-",
                             "-vf", f"scale={W * SCALE}:{H * SCALE}:flags=neighbor",
                             "-c:v", "libx264", "-preset", "medium", "-crf", "18", "-pix_fmt", "yuv420p",
                             str(silent)], stdin=subprocess.PIPE)
    thumb = first = None
    n_frames = int(total * FPS)
    page_i, last_blip = 0, -1
    for f in range(n_frames):
        t = f / FPS
        while page_i + 1 < len(pages) and t >= pages[page_i + 1].start:
            page_i += 1
        pg = pages[page_i] if t >= pages[0].start else None
        mech.set_action(pg.action if pg else pages[0].action)
        for ev in mech.step(1 / FPS):
            if ev in audio.SFX:
                track.add(t, audio.SFX[ev](), 0.5)

        img = bg.copy()
        d = ImageDraw.Draw(img)
        if f % 20 < 10:  # twinkle
            d.point(((seed + f // 20 * 37) % W, (seed // 3 + f // 20 * 53) % 250), fill=P.WHITE)
        mech.draw(d, pg.show if pg else set())

        # faces: everyone looks at whoever is talking
        anchors = mech.anchors()
        speaker = pg.speaker if pg else None
        typing = bool(pg and t < pg.start + pg.typed)
        spos = anchors.get(speaker)
        for name, (x, y) in anchors.items():
            look = (0, 0) if (spos is None or name == speaker) else (spos[0] - x, spos[1] - y)
            blink = (f + hash(name) % 50) % 95 < 3
            face(d, x, y, name == speaker, blink, look, mouth_open=typing and (f // 3) % 2 == 0)

        # header: show name, episode, hook (visible from the very first frame)
        draw_text(d, 10, 22, SHOW, P.YELLOW, 1, shadow=P.INK)
        draw_text(d, 10 + text_width(SHOW) + 6, 22, f"EP {int(spec.get('episode', 1)):02d}", P.GREY, 1)
        for i, line in enumerate(hook):
            draw_line_hl(d, 10, 36 + i * 17, line, 2, P.WHITE, P.YELLOW)
        if pg and pg.label:
            lw = text_width(pg.label, 1)
            d.rectangle([118 - lw // 2 - 4, 98, 118 + lw // 2 + 4, 110], fill=P.INK)
            draw_text(d, 118 - lw // 2, 101, pg.label, P.YELLOW, 1)

        # dialog box
        if pg:
            x0, y0, x1, y1 = BOX
            col = mech.cast.get(speaker, P.YELLOW)
            d.rectangle([x0, y0, x1, y1], fill=P.INK, outline=P.WHITE)
            d.rectangle([x0 + 2, y0 + 2, x1 - 2, y1 - 2], outline=P.GREY)
            if speaker:
                tw = text_width(speaker) + 8
                d.rectangle([x0 + 6, y0 - 9, x0 + 6 + tw, y0 + 1], fill=col, outline=P.WHITE)
                draw_text(d, x0 + 10, y0 - 7, speaker, P.INK, 1)
            shown = int((t - pg.start) * TYPE_CPS)
            left = shown
            for li, line in enumerate(pg.lines):
                part = line[: max(0, left)]
                left -= len(line)
                draw_text(d, x0 + 8, y0 + 8 + li * 17, part, P.WHITE if speaker else P.YELLOW, 2)
            if shown < sum(len(x) for x in pg.lines) and shown != last_blip and shown % 2 == 0:
                track.add(t, audio.blip(pitch.get(speaker, 1.3), shown), 0.22)
                last_blip = shown
            elif not typing and (f // 8) % 2:
                d.polygon([(x1 - 14, y1 - 10), (x1 - 8, y1 - 10), (x1 - 11, y1 - 6)], fill=P.WHITE)
        proc.stdin.write(img.tobytes())
        first = first or img
        if thumb is None and pg and t > pg.start + pg.typed:
            thumb = img

    proc.stdin.close()
    if proc.wait() != 0:
        raise RuntimeError("ffmpeg failed while encoding the episode")
    wav = out.with_suffix(".wav")
    track.write(wav, total)
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", str(silent), "-i", str(wav),
                    "-c:v", "copy", "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", "-shortest", str(out)],
                   check=True)
    silent.unlink()
    wav.unlink()
    (thumb or first).resize((W * SCALE, H * SCALE), Image.NEAREST).save(out.with_suffix(".jpg"), quality=90)
    log(f"rendered {out.name}: {total:.1f}s")
    return out


def load(path: Path) -> dict:
    return json.loads(Path(path).read_text())
