import subprocess
import sys
from pathlib import Path

import pytest
import yaml

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from creator import config  # noqa: E402


def fake_transcript(duration=90.0):
    segs, t, n = [], 0.0, 0
    while t + 5 <= duration:
        words = [{"start": round(t + k, 2), "end": round(t + k + 0.8, 2), "word": f"word{n}_{k}"} for k in range(5)]
        segs.append({"start": t, "end": t + 5, "text": " ".join(w["word"] for w in words), "words": words})
        t += 5
        n += 1
    return {"duration": duration, "segments": segs}


@pytest.fixture
def cfg(tmp_path):
    raw = yaml.safe_load((Path(__file__).resolve().parents[1] / "config.example.yaml").read_text())
    raw["workspace"] = str(tmp_path / "ws")
    raw["platforms"]["youtube"]["enabled"] = False
    raw["sponsors"]["file"] = str(tmp_path / "sponsors.yaml")
    (tmp_path / "config.yaml").write_text(yaml.safe_dump(raw))
    return config.load(tmp_path / "config.yaml")


@pytest.fixture(scope="session")
def sample_video(tmp_path_factory):
    out = tmp_path_factory.mktemp("media") / "build.mp4"
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error",
                    "-f", "lavfi", "-i", "testsrc2=size=1280x720:rate=30:duration=40",
                    "-f", "lavfi", "-i", "sine=frequency=440:duration=40",
                    "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", str(out)], check=True)
    return out
