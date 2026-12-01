"""The MILE ZERO sound: an original theme, the machine's three-note chime, and every sound effect,
synthesised with numpy. Nothing sampled, nothing licensed, so nothing can be claimed."""
from __future__ import annotations

import numpy as np

SR = 24000
BPM = 84
BEAT = 60 / BPM
# The theme. Its first three notes are the machine's chime; the whole thing plays over every end card.
MOTIF = [(74, 0.5), (81, 0.5), (80, 1.0), (81, 0.5), (74, 1.5)]
ANSWER = [(77, 0.5), (76, 0.5), (74, 0.5), (73, 0.5), (74, 2.0)]
_rng = np.random.default_rng(7)


def hz(m):
    return 440.0 * 2 ** ((m - 69) / 12)


def tt(d):
    return np.arange(int(d * SR)) / SR


def env(n, a=0.005, r=0.05):
    e = np.ones(n)
    ai, ri = max(1, int(a * SR)), max(1, int(r * SR))
    e[:ai] = np.linspace(0, 1, ai)
    if ri < n:
        e[-ri:] *= np.linspace(1, 0, ri)
    return e


def noise(d):
    return _rng.uniform(-1, 1, int(d * SR))


def lowpass(x, k=8):
    return np.convolve(x, np.ones(k) / k, mode="same")


def highpass(x, k=8):
    return x - lowpass(x, k)


# ---------------------------------------------------------------- instruments
def music_box(m, d=2.2):
    t, f = tt(d), hz(m)
    y = sum(a * np.sin(2 * np.pi * f * p * t) * np.exp(-t * dk) for p, a, dk in
            ((1, 1.0, 1.4), (2.0, 0.3, 3.0), (3.98, 0.18, 6.0), (5.9, 0.07, 9.0)))
    return y * env(len(t), 0.002, 0.3)


def bell(m, d=1.8):
    t, f = tt(d), hz(m)
    idx = 2.2 * np.exp(-t * 3)
    return np.sin(2 * np.pi * f * t + idx * np.sin(2 * np.pi * f * 1.4 * t)) * np.exp(-t * 2.2) * env(len(t), 0.002, 0.2)


def pad(ms, d, attack=1.6):
    t = tt(d)
    y = np.zeros_like(t)
    for m in ms:
        for det in (-0.004, 0, 0.0045):
            f = hz(m) * (1 + det)
            y += sum(np.sin(2 * np.pi * f * h * t) / h for h in range(1, 7))
    y *= (0.75 + 0.25 * np.sin(2 * np.pi * 0.11 * t))
    return y / (len(ms) * 3) * env(len(t), attack, 1.2)


def kick(d=0.4):
    t = tt(d)
    f = 42 + 70 * np.exp(-t * 18)
    return np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t * 9)


# ---------------------------------------------------------------- sound effects
def chime():
    out = np.zeros(int(1.8 * SR))
    for i, (m, _) in enumerate(MOTIF[:3]):
        b = bell(m + 12, 1.2) * 0.8
        s = int(i * 0.17 * SR)
        out[s:s + len(b)] += b[: len(out) - s]
    return out


def theme_end(d=5.0):
    out = np.zeros(int(d * SR))
    t0 = 0.0
    for m, beats in MOTIF:
        mb = music_box(m, 2.4)
        s = int(t0 * SR)
        out[s:s + len(mb)] += mb[: len(out) - s] * 0.9
        t0 += beats * BEAT * 0.62
    p = pad([50, 57, 62, 65], d, 0.6) * 0.55
    out += p[: len(out)]
    k = kick(0.6)
    out[: len(k)] += k * 0.9
    return out


def underscore(d):
    """Low drone in D with a slow heartbeat and the motif's ghost every 16 beats."""
    out = pad([38, 45, 50], d, 2.5) * 0.5
    t = 0.0
    i = 0
    while t < d - 0.5:
        k = kick(0.4) * (0.35 if i % 2 == 0 else 0.22)
        s = int(t * SR)
        out[s:s + len(k)] += k[: len(out) - s]
        t += BEAT * (0.42 if i % 2 == 0 else 1.58)
        i += 1
    t = BEAT * 8
    while t < d - 3:
        for j, (m, b) in enumerate(ANSWER[:4]):
            mb = music_box(m - 12, 1.6) * 0.12
            s = int((t + j * BEAT * 0.9) * SR)
            out[s:s + len(mb)] += mb[: max(0, len(out) - s)]
        t += BEAT * 16
    return out


def crickets(d):
    t = tt(d)
    gate = ((np.sin(2 * np.pi * 14 * t) > 0.3) & (np.sin(2 * np.pi * 0.9 * t) > -0.2)).astype(float)
    gate = lowpass(gate, 40)
    c = np.sin(2 * np.pi * 4300 * t) * gate * 0.25 + np.sin(2 * np.pi * 3700 * t + 1) * np.roll(gate, 3000) * 0.18
    wind = lowpass(noise(d), 60) * (0.6 + 0.4 * np.sin(2 * np.pi * 0.07 * t))
    hum = (np.sin(2 * np.pi * 60 * t) + 0.5 * np.sin(2 * np.pi * 120 * t) + 0.2 * np.sin(2 * np.pi * 180 * t)) * 0.12
    return c * 0.4 + wind * 0.5 + hum


def car_arrive(d=3.0):
    t = tt(d)
    k = np.clip(t / (d * 0.75), 0, 1)
    f = 55 - 25 * k
    eng = np.sin(2 * np.pi * np.cumsum(f) / SR) + 0.4 * np.sin(2 * np.pi * np.cumsum(f * 2) / SR)
    rumble = lowpass(noise(d), 30)
    amp = np.clip(t / (d * 0.3), 0, 1) * np.clip((d - t) / (d * 0.25), 0, 1)
    crunch = np.zeros_like(t)
    s = int(d * 0.72 * SR)
    g = lowpass(noise(0.5), 4) * np.exp(-tt(0.5) * 6)
    crunch[s:s + len(g)] = g[: len(crunch) - s] * 0.6
    return (eng * 0.5 + rumble * 0.8) * amp + crunch


def truck_pass(d=2.6):
    t = tt(d)
    k = t / d
    amp = np.exp(-((k - 0.5) / 0.18) ** 2)
    dop = np.where(k < 0.5, 1.06, 0.93)
    horn = np.zeros_like(t)
    hs = (k > 0.25) & (k < 0.55)
    for f in (233, 294):
        ph = np.cumsum(f * dop) / SR
        horn += np.sign(np.sin(2 * np.pi * ph)) * 0.5
    horn = lowpass(horn, 6) * hs * 0.6
    rumble = lowpass(noise(d), 18) * 2.2
    return (rumble + horn) * amp


def air_brake(d=0.8):
    return highpass(noise(d), 3) * np.exp(-tt(d) * 3) * 0.6


def footsteps(d, pace=0.42):
    out = np.zeros(int(d * SR))
    t = 0.0
    while t < d - 0.1:
        s = int(t * SR)
        g = lowpass(noise(0.06), 6) * np.exp(-tt(0.06) * 60)
        out[s:s + len(g)] += g * 0.5
        t += pace
    return out


def ting():
    t = tt(0.9)
    return sum(np.sin(2 * np.pi * f * t) * np.exp(-t * dk) for f, dk in ((2350, 5), (3420, 8), (5110, 12))) * 0.35


def coin_drop():
    out = np.zeros(int(0.7 * SR))
    for i, d in enumerate((0.0, 0.11, 0.19, 0.24)):
        p = ting()[: int(0.3 * SR)] * (0.8 - i * 0.15)
        s = int(d * SR)
        out[s:s + len(p)] += p[: len(out) - s]
    return out


def ka_chunk():
    out = np.zeros(int(1.4 * SR))
    motor = np.sign(np.sin(2 * np.pi * 95 * tt(0.45))) * 0.12 * env(int(0.45 * SR), 0.05, 0.1)
    out[: len(motor)] += lowpass(motor, 5)
    s = int(0.5 * SR)
    t = tt(0.6)
    thud = np.sin(2 * np.pi * (60 + 80 * np.exp(-t * 25)) * t) * np.exp(-t * 10)
    clank = highpass(noise(0.6), 2) * np.exp(-t * 30) * 0.5
    out[s:s + len(t)] += thud + clank
    s2 = int(0.72 * SR)
    out[s2:s2 + int(0.2 * SR)] += highpass(noise(0.2), 2) * np.exp(-tt(0.2) * 40) * 0.3
    return out


def counter_tick():
    out = np.zeros(int(1.6 * SR))
    c = highpass(noise(0.03), 2) * np.exp(-tt(0.03) * 120)
    out[: len(c)] += c
    b = bell(81 + 12, 1.4) * 0.5
    s = int(0.32 * SR)
    out[s:s + len(b)] += b[: len(out) - s]
    return out


def a0_swell(d=2.0):
    t = tt(d)
    shimmer = sum(np.sin(2 * np.pi * f * t) for f in (1180, 1245, 1661)) * (0.5 + 0.5 * np.sin(2 * np.pi * 7 * t))
    low = np.sin(2 * np.pi * 49 * t)
    e = np.sin(np.pi * np.clip(t / d, 0, 1))
    return (shimmer * 0.08 + low * 0.5) * e


def freeze_fx():
    t = tt(1.4)
    rise = highpass(noise(1.4), 2) * (t / 1.4) ** 3 * 0.8
    out = np.concatenate([rise, kick(0.8) * 1.2])
    return out


def buzz(d=1.2):
    t = tt(d)
    gate = (np.repeat(_rng.random(int(d * 14) + 1), SR // 14)[: len(t)] > 0.45).astype(float)
    return np.sign(np.sin(2 * np.pi * 120 * t)) * 0.15 * lowpass(gate, 60)


def creak(d=1.4):
    t = tt(d)
    f = 260 - 90 * t / d + 25 * np.sin(2 * np.pi * 9 * t)
    y = np.sin(2 * np.pi * np.cumsum(f) / SR + 3 * np.sin(2 * np.pi * np.cumsum(f * 1.5) / SR))
    return y * 0.25 * env(len(t), 0.1, 0.3)


def coin_cascade(d=1.6):
    out = np.zeros(int(d * SR))
    for i in range(26):
        p = ting()[: int(0.25 * SR)] * (0.5 + 0.5 * _rng.random()) * 0.4
        s = int(_rng.random() * (d - 0.3) * SR)
        out[s:s + len(p)] += p
    return out


def reverb(x, seconds=2.2, wet=0.25):
    n = int(seconds * SR)
    ir = _rng.uniform(-1, 1, n) * np.exp(-np.arange(n) / SR * (6.9 / seconds))
    ir[0] = 0
    size = 1 << int(np.ceil(np.log2(len(x) + n)))
    y = np.fft.irfft(np.fft.rfft(x, size) * np.fft.rfft(ir, size), size)[: len(x)]
    y /= np.max(np.abs(y)) + 1e-9
    return x * (1 - wet) + y * wet * (np.max(np.abs(x)) + 1e-9)


SFX = {"arrive_car": car_arrive, "arrive_truck": lambda: np.concatenate([car_arrive(2.6) * 1.4, air_brake()]),
       "truck_pass": truck_pass, "coin_show": ting, "pay": coin_drop, "dispense": ka_chunk,
       "counter_tick": counter_tick, "a0_glow": a0_swell, "freeze": freeze_fx, "lights_flicker": buzz,
       "door_open": creak, "reveal_coins": coin_cascade}
