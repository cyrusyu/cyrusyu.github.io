"""Cut a clip, reframe it to 9:16 with a blurred fill, burn in word-timed captions, normalize audio."""
from __future__ import annotations

import subprocess
from pathlib import Path

W, H = 1080, 1920


def _ass_time(t: float) -> str:
    t = max(t, 0.0)
    h, rem = divmod(t, 3600)
    m, s = divmod(rem, 60)
    return f"{int(h)}:{int(m):02d}:{s:05.2f}"


def caption_chunks(transcript: dict, start: float, end: float, max_words: int = 3, max_len: float = 1.4):
    """Group the words inside [start, end] into short on-screen chunks, timed relative to the clip."""
    words = [w for s in transcript["segments"] for w in s.get("words", [])
             if w["start"] >= start - 0.05 and w["end"] <= end + 0.05]
    chunks, cur = [], []
    for w in words:
        if cur and (len(cur) >= max_words or w["end"] - cur[0]["start"] > max_len):
            chunks.append(cur)
            cur = []
        cur.append(w)
    if cur:
        chunks.append(cur)
    return [
        (max(c[0]["start"] - start, 0.0), min(c[-1]["end"] - start, end - start), " ".join(w["word"] for w in c))
        for c in chunks
    ]


def write_ass(chunks, path: Path, font: str = "Inter") -> Path:
    def esc(text: str) -> str:
        return text.replace("\\", "").replace("{", "(").replace("}", ")").upper()

    lines = [
        "[Script Info]", "ScriptType: v4.00+", f"PlayResX: {W}", f"PlayResY: {H}", "",
        "[V4+ Styles]",
        "Format: Name, Fontname, Fontsize, PrimaryColour, OutlineColour, BackColour, Bold, BorderStyle, "
        "Outline, Shadow, Alignment, MarginL, MarginR, MarginV",
        f"Style: Cap,{font},84,&H00FFFFFF,&H00000000,&H64000000,1,1,6,0,2,80,80,520",
        "", "[Events]", "Format: Layer, Start, End, Style, Text",
    ]
    for a, b, text in chunks:
        lines.append(f"Dialogue: 0,{_ass_time(a)},{_ass_time(b)},Cap,{esc(text)}")
    path.write_text("\n".join(lines) + "\n")
    return path


def render_short(video: Path, transcript: dict, start: float, end: float, out: Path, font: str = "Inter") -> Path:
    out.parent.mkdir(parents=True, exist_ok=True)
    ass = write_ass(caption_chunks(transcript, start, end), out.with_suffix(".ass"), font)
    # ffmpeg filter args need ':' and '\' escaped inside the path
    ass_arg = str(ass).replace("\\", "/").replace(":", r"\:")
    graph = (
        f"[0:v]split=2[bg][fg];"
        f"[bg]scale={W}:{H}:force_original_aspect_ratio=increase,crop={W}:{H},boxblur=30:2[bgb];"
        f"[fg]scale={W}:-2[fgs];"
        f"[bgb][fgs]overlay=(W-w)/2:(H-h)/2,subtitles='{ass_arg}'[v]"
    )
    cmd = [
        "ffmpeg", "-y", "-loglevel", "error",
        "-ss", f"{start:.2f}", "-to", f"{end:.2f}", "-i", str(video),
        "-filter_complex", graph, "-map", "[v]", "-map", "0:a?",
        "-af", "loudnorm=I=-14:TP=-1.5:LRA=11",
        "-c:v", "libx264", "-preset", "medium", "-crf", "20", "-pix_fmt", "yuv420p",
        "-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart", "-r", "30",
        str(out),
    ]
    subprocess.run(cmd, check=True)
    thumbnail(out, out.with_suffix(".jpg"), at=min(1.0, (end - start) / 2))
    return out


def thumbnail(video: Path, out: Path, at: float = 1.0) -> Path:
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-ss", f"{at:.2f}", "-i", str(video),
                    "-frames:v", "1", "-q:v", "3", str(out)], check=True)
    return out


def probe_duration(video: Path) -> float:
    r = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration",
                        "-of", "default=nw=1:nk=1", str(video)], check=True, capture_output=True, text=True)
    return float(r.stdout.strip())
