"""Character voices with Kokoro-82M (Apache-2.0: free, commercial use allowed), run locally on CPU."""
from __future__ import annotations

import hashlib
import urllib.request
from pathlib import Path

import numpy as np

SR = 24000
MODEL_URL = "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/"
FILES = ["kokoro-v1.0.int8.onnx", "voices-v1.0.bin"]
_engine = None


def download(model_dir: Path, log=print) -> None:
    model_dir.mkdir(parents=True, exist_ok=True)
    for f in FILES:
        target = model_dir / f
        if not target.exists():
            log(f"downloading {f} (one time, ~{90 if f.endswith('onnx') else 28} MB)")
            urllib.request.urlretrieve(MODEL_URL + f, target)


def engine(model_dir: Path):
    global _engine
    if _engine is None:
        from kokoro_onnx import Kokoro
        download(model_dir)
        _engine = Kokoro(str(model_dir / FILES[0]), str(model_dir / FILES[1]))
    return _engine


def speak(text: str, voice: str, model_dir: Path, cache: Path, speed: float = 1.0) -> np.ndarray:
    """Mono float32 at 24 kHz. Cached by (voice, speed, text) so re-renders cost nothing."""
    cache.mkdir(parents=True, exist_ok=True)
    key = hashlib.sha1(f"{voice}|{speed}|{text}".encode()).hexdigest()[:16]
    f = cache / f"{key}.npy"
    if f.exists():
        return np.load(f)
    lang = "en-gb" if voice.startswith("b") else "en-us"
    audio, sr = engine(model_dir).create(text, voice=voice, speed=speed, lang=lang)
    assert sr == SR
    audio = trim(np.asarray(audio, dtype=np.float32))
    np.save(f, audio)
    return audio


def trim(x: np.ndarray, thresh: float = 0.01) -> np.ndarray:
    idx = np.where(np.abs(x) > thresh)[0]
    if len(idx) == 0:
        return x
    return x[max(0, idx[0] - 240): idx[-1] + 2400]


def machine_fx(x: np.ndarray) -> np.ndarray:
    """The machine's signature voice: a small speaker behind glass, a faint electrical shimmer, a slapback."""
    n = len(x)
    spec = np.fft.rfft(x)
    freqs = np.fft.rfftfreq(n, 1 / SR)
    band = np.clip((freqs - 180) / 220, 0, 1) * np.clip((5200 - freqs) / 1800, 0, 1)
    band *= 1 + 0.6 * np.exp(-((freqs - 1800) / 700) ** 2)  # boxy speaker resonance
    y = np.fft.irfft(spec * band, n)
    t = np.arange(n) / SR
    y = y * (0.86 + 0.14 * np.sin(2 * np.pi * 42 * t))
    d = int(0.019 * SR)
    out = np.copy(y)
    out[d:] += 0.28 * y[:-d]
    return out / (np.max(np.abs(out)) + 1e-9) * 0.9
