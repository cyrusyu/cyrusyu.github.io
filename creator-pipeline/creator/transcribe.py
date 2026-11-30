"""Speech to text with word timings, run locally (free) with faster-whisper."""
from __future__ import annotations

import json
from pathlib import Path


def transcribe(video: Path, out: Path, model: str = "small.en", device: str = "auto") -> dict:
    if out.exists():
        return json.loads(out.read_text())
    from faster_whisper import WhisperModel  # imported late: heavy, and tests don't need it

    whisper = WhisperModel(model, device=device, compute_type="default")
    segments, info = whisper.transcribe(str(video), word_timestamps=True, vad_filter=True)
    data = {
        "duration": info.duration,
        "segments": [
            {
                "start": round(s.start, 2),
                "end": round(s.end, 2),
                "text": s.text.strip(),
                "words": [{"start": round(w.start, 2), "end": round(w.end, 2), "word": w.word.strip()}
                          for w in (s.words or [])],
            }
            for s in segments
        ],
    }
    out.write_text(json.dumps(data, indent=1))
    return data


def as_timestamped_text(transcript: dict) -> str:
    return "\n".join(f"[{s['start']:.1f}-{s['end']:.1f}] {s['text']}" for s in transcript["segments"])
