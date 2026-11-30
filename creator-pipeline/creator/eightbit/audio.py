"""Chiptune music, text blips and mechanism sounds, synthesised with numpy. Free and royalty-free by construction."""
from __future__ import annotations

import random
import wave

import numpy as np

SR = 22050


def _env(n, attack=0.005, release=0.04):
    e = np.ones(n)
    a, r = int(attack * SR), int(release * SR)
    if a:
        e[:a] = np.linspace(0, 1, a)
    if r and r < n:
        e[-r:] *= np.linspace(1, 0, r)
    return e


def square(freq, dur, duty=0.25):
    t = np.arange(int(dur * SR)) / SR
    return np.where((t * freq) % 1.0 < duty, 1.0, -1.0) * _env(len(t))


def triangle(freq, dur):
    t = np.arange(int(dur * SR)) / SR
    return (2 * np.abs(2 * ((t * freq) % 1.0) - 1) - 1) * _env(len(t))


def noise(dur, seed=0, decay=30.0):
    n = int(dur * SR)
    rng = np.random.default_rng(seed)
    return rng.uniform(-1, 1, n) * np.exp(-np.arange(n) / SR * decay)


def midi(n):
    return 440.0 * 2 ** ((n - 69) / 12)


class Track:
    def __init__(self, seconds: float):
        self.buf = np.zeros(int(seconds * SR) + SR)

    def add(self, t: float, sig, vol: float):
        i = int(t * SR)
        j = min(len(self.buf), i + len(sig))
        if i < j:
            self.buf[i:j] += sig[: j - i] * vol

    def write(self, path, seconds: float):
        out = self.buf[: int(seconds * SR)]
        peak = np.max(np.abs(out)) or 1.0
        out = (out / peak * 0.9 * 32767).astype(np.int16)
        with wave.open(str(path), "wb") as w:
            w.setnchannels(1)
            w.setsampwidth(2)
            w.setframerate(SR)
            w.writeframes(out.tobytes())


def music(track: Track, seconds: float, seed: int, bpm: int = 116):
    """A 4-bar loop: square lead on a pentatonic scale, triangle bass, noise hats."""
    rng = random.Random(seed)
    root = rng.choice([57, 60, 62, 64])
    scale = [0, 2, 4, 7, 9, 12, 14, 16]
    beat = 60 / bpm
    lead = [rng.choice(scale) if rng.random() > 0.25 else None for _ in range(16)]
    bass = [0, 0, 5, 7] if rng.random() > 0.5 else [0, 9, 5, 7]
    t, step = 0.0, 0
    while t < seconds:
        bar = (step // 8) % 4
        if step % 2 == 0:
            note = lead[(step // 2) % 16]
            if note is not None:
                track.add(t, square(midi(root + 12 + note), beat * 0.9, 0.25), 0.07)
        if step % 4 == 0:
            track.add(t, triangle(midi(root - 12 + bass[bar]), beat * 1.9), 0.16)
        if step % 2 == 1:
            track.add(t, noise(0.03, step), 0.03)
        t += beat / 2
        step += 1


def blip(pitch: float, k: int):
    return square(330 * pitch * (1 + 0.06 * ((k * 7) % 5 - 2)), 0.035, 0.5)


SFX = {
    "click": lambda: noise(0.025, 1, 120) * 1.0,
    "block": lambda: square(90, 0.09, 0.5),
    "fire": lambda: np.convolve(noise(0.22, 2, 14), np.ones(6) / 6, mode="same"),
}
