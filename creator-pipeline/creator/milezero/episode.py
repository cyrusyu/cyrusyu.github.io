"""Episode spec -> timeline -> voices + score -> 3D render -> captioned 1080x1920 MP4.

A spec is a short JSON script (see series/mile-zero/episodes/). Beats run in order:
  {"say": "MACHINE", "text": "...", "shot": "screen", "face": "smile"}   a spoken line
  {"event": "dispense", "shot": "tray"}                                    an action (see EVENTS)
  {"pause": 0.8}                                                           silence
Any beat may set "shot" (camera, see SHOTS); it holds until another beat changes it.
"parallel": true lets an event run under the following lines instead of before them."""
from __future__ import annotations

import json
import subprocess
import wave
from pathlib import Path

import numpy as np

from . import score, voices
from .score import SR

FPS, W, H = 30, 720, 1280
EVENTS = {"arrive": 3.2, "coin_show": 1.4, "pay": 1.0, "dispense": 1.5, "pickup": 0.8, "use_item": 1.2,
          "freeze": 1.8, "truck_pass": 2.6, "counter_tick": 1.4, "a0_glow": 1.8, "lights_flicker": 1.3,
          "door_open": 1.5, "reveal_coins": 1.8}
SHOTS = {"establish", "wide", "machine", "screen", "customer", "ots", "hand", "slot", "tray", "counter",
         "a0", "road", "inside", "top"}
FACES = {"talk", "smile", "suspicious", "glitch", "neutral"}
MACHINE_VOICE = "bm_george"
END_CARD = 4.6


class SpecError(ValueError):
    pass


def validate(spec: dict) -> None:
    cust = spec.get("customer", {})
    for k in ("name", "voice", "arrives"):
        if not cust.get(k):
            raise SpecError(f"customer.{k} is required")
    if cust["arrives"] not in ("car", "walk", "truck"):
        raise SpecError("customer.arrives must be car, walk or truck")
    speakers = {"MACHINE", cust["name"]}
    for b in spec.get("beats", []):
        if "say" in b:
            if b["say"] not in speakers:
                raise SpecError(f"{b['say']!r} can't speak here; speakers are {sorted(speakers)}")
            if not b.get("text"):
                raise SpecError("a spoken beat needs text")
        elif "event" in b:
            if b["event"] not in EVENTS:
                raise SpecError(f"unknown event {b['event']!r}; use one of {sorted(EVENTS)}")
        elif "pause" not in b:
            raise SpecError(f"beat needs say, event or pause: {b}")
        if b.get("shot") and b["shot"] not in SHOTS:
            raise SpecError(f"unknown shot {b['shot']!r}; use one of {sorted(SHOTS)}")
        if b.get("face") and b["face"] not in FACES:
            raise SpecError(f"unknown face {b['face']!r}")
    if not spec.get("beats") or spec["beats"][0].get("event") != "arrive":
        raise SpecError("the first beat must be the arrive event")
    if not any(b.get("event") == "dispense" for b in spec["beats"]):
        raise SpecError("every episode sells something: include a dispense event")


def _add(buf: np.ndarray, t: float, sig: np.ndarray, vol: float = 1.0) -> None:
    i = int(t * SR)
    if i >= len(buf):
        return
    j = min(len(buf), i + len(sig))
    buf[i:j] += sig[: j - i] * vol


def build(spec: dict, model_dir: Path, cache: Path) -> tuple[dict, dict]:
    """Returns (timeline for the renderer, audio stems + caption cues)."""
    validate(spec)
    cust = spec["customer"]
    t, shot = 0.3, "establish"
    shots, lines, events, cues = [], [], [], []
    clips = []  # (t, who, audio)
    first_machine_line = True

    def set_shot(name):
        nonlocal shot
        if name and name != shot:
            shots.append((t, shot))
            shot = name

    for b in spec["beats"]:
        set_shot(b.get("shot"))
        if "say" in b:
            who = "MACHINE" if b["say"] == "MACHINE" else "CUSTOMER"
            if who == "MACHINE" and first_machine_line:
                events.append({"t": max(0.0, t - 0.25), "type": "chime", "dur": 0.6})
                first_machine_line = False
            raw = voices.speak(b["text"], MACHINE_VOICE if who == "MACHINE" else cust["voice"], model_dir, cache,
                               speed=b.get("speed", 0.92 if who == "MACHINE" else 1.0))
            audio = voices.machine_fx(raw) if who == "MACHINE" else raw
            d = len(audio) / SR
            lines.append({"t0": t, "t1": t + d, "who": who, "face": b.get("face", "talk")})
            clips.append((t, who, audio))
            cues.append({"t0": t, "t1": t + d, "who": who, "text": b["text"], "big": b.get("big", False)})
            t += d + b.get("gap", 0.22)
        elif "event" in b:
            dur = b.get("dur", EVENTS[b["event"]])
            e = {"t": t, "type": b["event"], "dur": dur}
            events.append(e)
            if not b.get("parallel"):
                t += dur + 0.1
        else:
            t += float(b["pause"])
    shots.append((t, shot))
    end_t = t + 0.2
    tick = [e for e in events if e["type"] == "counter_tick"]
    if not tick:
        events.append({"t": end_t, "type": "counter_tick", "dur": 1.4})
    duration = end_t + END_CARD

    shot_list, prev = [], 0.0
    for t1, name in shots:
        if t1 > prev:
            shot_list.append({"t0": prev, "t1": t1, "shot": name})
        prev = t1
    shot_list.append({"t0": prev, "t1": duration + 1, "shot": spec.get("end_shot", "counter")})

    n_frames = int(duration * FPS) + 1
    env = {"MACHINE": np.zeros(n_frames), "CUSTOMER": np.zeros(n_frames)}
    voice_bus = np.zeros(int((duration + 1) * SR))
    for t0, who, audio in clips:
        _add(voice_bus, t0, audio, 0.95)
        hop = SR // FPS
        for k in range(0, len(audio) - hop, hop):
            f = int(t0 * FPS) + k // hop
            if f < n_frames:
                env[who][f] = float(np.sqrt(np.mean(audio[k:k + hop] ** 2)))
    for who in env:
        peak = env[who].max() or 1
        env[who] = np.round(np.clip(env[who] / peak * 1.3, 0, 1), 3)

    timeline = {"w": W, "h": H, "fps": FPS, "duration": duration, "customer_no": spec["customer_no"],
                "customer": cust, "item": spec.get("item", {}), "coins": spec["customer_no"] - 1,
                "shots": shot_list, "lines": lines, "events": events,
                "env": {k: v.tolist() for k, v in env.items()}, "idle_face": spec.get("idle_face", "neutral")}
    return timeline, {"voice": voice_bus, "events": events, "duration": duration, "end_t": end_t,
                      "cues": cues, "arrives": cust["arrives"], "lines": lines}


def mix(stems: dict) -> np.ndarray:
    d = stems["duration"]
    n = int((d + 1) * SR)
    music, sfx, amb = np.zeros(n), np.zeros(n), np.zeros(n)
    end_t = stems["end_t"]
    freeze = next((e for e in stems["events"] if e["type"] == "freeze"), None)

    a = score.crickets(d + 1)[:n]
    if freeze:  # the world stops: so does every ambient sound
        cut = int((freeze["t"] + 1.4) * SR)
        a[cut:] *= 0
        music_end = freeze["t"] + 1.4
    else:
        music_end = end_t
    amb += a * 0.22
    u = score.underscore(music_end + 1)
    music[: len(u)] += u[:n] * np.r_[np.ones(int(music_end * SR)), np.linspace(1, 0, len(u) - int(music_end * SR))][: len(u)] * 0.5
    if freeze:  # a single high held tone while time is stopped
        tone = score.pad([86, 93], d - freeze["t"], 0.8) * 0.18
        _add(music, freeze["t"] + 1.4, tone)
    _add(music, end_t, score.theme_end(END_CARD + 0.6), 0.9)

    for e in stems["events"]:
        typ = e["type"]
        if typ == "chime":
            _add(sfx, e["t"], score.chime(), 0.45)
        elif typ == "arrive":
            if stems["arrives"] == "walk":
                _add(sfx, e["t"], score.footsteps(e["dur"]), 0.5)
            else:
                _add(sfx, e["t"], score.SFX["arrive_" + stems["arrives"]](), 0.55)
                _add(sfx, e["t"] + e["dur"] * 0.72, score.footsteps(e["dur"] * 0.28 + 0.3), 0.45)
        elif typ in score.SFX:
            gain = {"dispense": 0.9, "truck_pass": 0.8, "counter_tick": 0.6, "freeze": 0.7}.get(typ, 0.55)
            _add(sfx, e["t"], score.SFX[typ](), gain)

    voice = stems["voice"][:n]
    active = np.convolve((np.abs(voice) > 0.02).astype(float), np.ones(SR // 5) / (SR // 5), mode="same")
    duck = 1 - 0.55 * np.clip(active * 3, 0, 1)
    music = score.reverb(music, 2.6, 0.3) * duck
    sfx = score.reverb(sfx, 1.2, 0.15)
    voice = score.reverb(voice, 0.9, 0.08)
    out = voice * 1.0 + music * 0.32 + sfx * 0.55 + amb
    out = out[: int(d * SR)]
    return out / (np.max(np.abs(out)) + 1e-9) * 0.89


def write_wav(path: Path, x: np.ndarray) -> None:
    with wave.open(str(path), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes((np.clip(x, -1, 1) * 32767).astype(np.int16).tobytes())


def _ts(t: float) -> str:
    t = max(0.0, t)
    h, r = divmod(t, 3600)
    m, s = divmod(r, 60)
    return f"{int(h)}:{int(m):02d}:{s:05.2f}"


def captions(spec: dict, stems: dict, path: Path) -> Path:
    """Word-chunk captions (amber = the machine, white = the customer), the series badge, and the end card."""
    n = spec["customer_no"]
    lines = [
        "[Script Info]", "ScriptType: v4.00+", "PlayResX: 1080", "PlayResY: 1920", "WrapStyle: 0", "",
        "[V4+ Styles]",
        "Format: Name, Fontname, Fontsize, PrimaryColour, OutlineColour, BackColour, Bold, BorderStyle, Outline, "
        "Shadow, Alignment, MarginL, MarginR, MarginV",
        "Style: Machine,DejaVu Sans,78,&H0047B3FF,&H00000000,&H96000000,1,1,7,2,2,90,170,560",
        "Style: Customer,DejaVu Sans,78,&H00F4F1EC,&H00000000,&H96000000,1,1,7,2,2,90,170,560",
        "Style: Big,DejaVu Sans,128,&H0047B3FF,&H00000000,&H96000000,1,1,9,3,2,90,170,560",
        "Style: Badge,DejaVu Sans,40,&H00F4F1EC,&H00000000,&H80000000,1,1,4,0,7,60,60,150",
        "Style: End,DejaVu Sans,96,&H0047B3FF,&H00000000,&H96000000,1,1,8,3,5,60,60,0",
        "Style: EndSub,DejaVu Sans,46,&H00F4F1EC,&H00000000,&H96000000,1,1,4,0,5,60,60,0",
        "", "[Events]", "Format: Layer, Start, End, Style, Text",
        f"Dialogue: 0,{_ts(0)},{_ts(stems['end_t'])},Badge,MILE ZERO  {{\\c&H0047B3FF&}}CUSTOMER #{n:03d}",
    ]
    for c in stems["cues"]:
        words = c["text"].split()
        style = "Big" if c["big"] else ("Machine" if c["who"] == "MACHINE" else "Customer")
        chunks, cur = [], []
        for w in words:
            cur.append(w)
            if len(cur) >= 4 or w.endswith((".", "?", "!", ",")) and len(cur) >= 2:
                chunks.append(cur)
                cur = []
        if cur:
            chunks.append(cur)
        total = sum(len(" ".join(ch)) for ch in chunks) or 1
        t = c["t0"]
        for ch in chunks:
            text = " ".join(ch)
            d = (c["t1"] - c["t0"]) * len(text) / total
            lines.append(f"Dialogue: 1,{_ts(t)},{_ts(t + d)},{style},{{\\fad(40,0)}}{text}")
            t += d
    e = stems["end_t"] + 1.2
    lines.append(f"Dialogue: 2,{_ts(e)},{_ts(stems['duration'])},End,{{\\fad(250,0)\\pos(540,1150)}}CUSTOMER #{n + 1:03d}")
    lines.append(f"Dialogue: 2,{_ts(e + 0.5)},{_ts(stems['duration'])},EndSub,{{\\fad(250,0)\\pos(540,1260)}}is already on the way")
    path.write_text("\n".join(lines) + "\n")
    return path


def render(cfg, spec_path: Path, out: Path, log=print) -> Path:
    spec = json.loads(Path(spec_path).read_text())
    model_dir = cfg.path("voices.model_dir", "models")
    cache = cfg.workspace / "cache" / "tts"
    out.parent.mkdir(parents=True, exist_ok=True)
    log(f"[{spec_path.name}] voices + timeline")
    timeline, stems = build(spec, model_dir, cache)
    tl_path = out.with_suffix(".timeline.json")
    tl_path.write_text(json.dumps(timeline))
    wav = out.with_suffix(".wav")
    write_wav(wav, mix(stems))
    ass = captions(spec, stems, out.with_suffix(".ass"))
    video = out.with_suffix(".video.mp4")
    renderer = Path(__file__).resolve().parents[2] / "renderer"
    log(f"[{spec_path.name}] rendering {timeline['duration']:.1f}s of 3D")
    subprocess.run(["node", str(renderer / "render.mjs"), str(tl_path), str(video)], check=True)
    ass_arg = str(ass).replace("\\", "/").replace(":", r"\:")
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", str(video), "-i", str(wav),
                    "-vf", f"subtitles='{ass_arg}'", "-af", "loudnorm=I=-14:TP=-1.5:LRA=11",
                    "-c:v", "libx264", "-preset", "medium", "-crf", "19", "-pix_fmt", "yuv420p",
                    "-c:a", "aac", "-b:a", "160k", "-ar", "48000", "-movflags", "+faststart", "-shortest", str(out)],
                   check=True)
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-ss", "1.0", "-i", str(out), "-frames:v", "1", "-q:v", "3",
                    str(out.with_suffix(".jpg"))], check=True)
    for p in (video, wav, tl_path):
        p.unlink(missing_ok=True)
    log(f"[{spec_path.name}] done: {out}")
    return out
