"""Mechanisms that move with real kinematics. Each one is a cast of characters with faces.

Coordinates are in the 270x480 logical canvas (upscaled 4x to 1080x1920 on export).
Angles use the math convention (counter-clockwise positive) with screen y flipped where drawn."""
from __future__ import annotations

import math

from . import palette as P

CX, CY = 122, 205  # stage centre; kept left of the platforms' right-hand button column

SPEEDS = {"drive": 1.0, "slow": 0.45, "fast": 2.2, "stop": 0.0, "reverse": -1.0, "fire": 2.2,
          "cross": 1.0, "uncross": 1.0}


def pt(cx, cy, r, a):
    return (cx + r * math.cos(a), cy - r * math.sin(a))


def circle(d, x, y, r, fill, outline=P.INK):
    d.ellipse([x - r, y - r, x + r, y + r], fill=fill, outline=outline)


def thick_line(d, a, b, w, color):
    d.line([a, b], fill=P.INK, width=w + 2)
    d.line([a, b], fill=color, width=w)


def face(d, x, y, talking: bool, blink: bool, look: tuple[float, float] = (0, 0), mouth_open: bool = False):
    x, y = int(round(x)), int(round(y))
    lx = 1 if look[0] > 4 else (-1 if look[0] < -4 else 0)
    ly = 1 if look[1] > 4 else (-1 if look[1] < -4 else 0)
    for ex in (x - 5, x + 2):
        if blink:
            d.rectangle([ex, y - 1, ex + 3, y - 1], fill=P.INK)
        else:
            d.rectangle([ex - 1, y - 4, ex + 4, y + 1], fill=P.INK)
            d.rectangle([ex, y - 3, ex + 3, y], fill=P.WHITE)
            px, py = ex + 1 + max(lx, 0), y - 2 + max(ly, 0) - (1 if ly < 0 else 0)
            px -= 1 if lx < 0 else 0
            d.rectangle([px, py, px + 1, py + 1], fill=P.INK)
    if talking and mouth_open:
        d.rectangle([x - 2, y + 4, x + 2, y + 7], fill=P.INK)
        d.rectangle([x - 1, y + 6, x + 1, y + 7], fill=P.RED)
    else:
        d.rectangle([x - 2, y + 5, x + 2, y + 5], fill=P.INK)


class Mechanism:
    cast: dict[str, tuple] = {}  # name -> colour, set per instance

    def __init__(self, params: dict):
        self.params = params
        self.omega = 0.0
        self.target = 1.0
        self.base = float(params.get("speed", 1.6))  # rad/s of the driving part at "drive"
        self.shake = 0.0

    def set_action(self, action: str):
        self.target = SPEEDS.get(action, 1.0)
        self.action = action

    def step(self, dt: float) -> list[str]:
        self.omega += (self.target - self.omega) * min(1.0, dt * 4)  # ease, so starts/stops read as physical
        self.shake = max(0.0, self.shake - dt)
        return self.advance(self.omega * self.base * dt)

    def advance(self, dtheta: float) -> list[str]:
        return []

    def anchors(self) -> dict[str, tuple[float, float]]:
        return {}

    def draw(self, d, show: set[str]):
        pass


# ---------------------------------------------------------------- gears
def gear_points(cx, cy, r, n, a, add=3.0, ded=3.5, steps_tip=2):
    pts = []
    pitch = 2 * math.pi / n
    for k in range(n):
        c = a + k * pitch
        for frac, rad in ((-0.5, r - ded), (-0.22, r - ded), (-0.14, r + add), (0.14, r + add), (0.22, r - ded)):
            pts.append(pt(cx, cy, rad, c + frac * pitch))
    return pts


class Gears(Mechanism):
    """A pinion driving a larger gear. Speed ratio and torque ratio are both N2/N1."""

    def __init__(self, params):
        super().__init__(params)
        self.n1, self.n2 = int(params.get("teeth1", 10)), int(params.get("teeth2", 20))
        m = 180 / (self.n1 + self.n2)  # module (px per tooth) so the pair spans ~180 px
        self.r1, self.r2 = m * self.n1 / 2, m * self.n2 / 2
        self.c1 = (CX - self.r2, CY)  # centres the pair on the stage
        self.c2 = (self.c1[0] + self.r1 + self.r2, CY)
        self.a1 = 0.0
        names = params.get("names", ["PINION", "BULL GEAR"])
        self.names = names
        self.cast = {names[0]: P.ORANGE, names[1]: P.TEAL}

    def a2(self):  # driven gear angle, phased so teeth interleave at the mesh point
        return math.pi - math.pi / self.n2 - self.a1 * self.n1 / self.n2

    def advance(self, dtheta):
        self.a1 -= dtheta  # clockwise pinion
        return []

    def anchors(self):
        return {self.names[0]: self.c1, self.names[1]: self.c2}

    def draw(self, d, show):
        for (cx, cy), r, n, a, col in ((self.c2, self.r2, self.n2, self.a2(), P.TEAL),
                                       (self.c1, self.r1, self.n1, self.a1, P.ORANGE)):
            d.polygon(gear_points(cx, cy, r, n, a), fill=col, outline=P.INK)
            circle(d, cx, cy, r * 0.62, P.shade(col, 0.8))
            for k in range(4 if n > 12 else 1):  # holes/marker make rotation readable
                hx, hy = pt(cx, cy, r * 0.42, a + k * math.pi / 2)
                circle(d, hx, hy, max(2, r * 0.09), P.INK, P.INK)
            circle(d, cx, cy, 3, P.STEEL_D)


# ---------------------------------------------------------------- ratchet
class Ratchet(Mechanism):
    """Sawtooth wheel + pawl. Forward (clockwise) the pawl rides up each ramp and drops: click.
    Backward the pawl meets the steep face and the wheel locks."""

    def __init__(self, params):
        super().__init__(params)
        self.n = int(params.get("teeth", 12))
        self.rr, self.h = 40.0, 11.0
        self.c = (CX, 228)
        self.pivot = (CX + 46, 160)
        self.a = 0.0
        self.names = params.get("names", ["RATCHET", "PAWL"])
        self.cast = {self.names[0]: P.ORANGE, self.names[1]: P.TEAL}
        self.blocked = False

    def frac_top(self, a):
        phi = (math.pi / 2 - a) % (2 * math.pi)
        return (phi * self.n / (2 * math.pi)) % 1.0

    def advance(self, dtheta):
        events = []
        before = self.frac_top(self.a)
        if dtheta >= 0:  # forward = clockwise
            self.blocked = False
            self.a -= dtheta
            after = self.frac_top(self.a)
            if before > 0.7 and after < 0.3:
                events.append("click")
        else:
            tooth = 2 * math.pi / self.n
            room = before * tooth  # angle left before the pawl hits the steep face
            move = min(-dtheta, max(room - 0.01, 0.0))
            self.a += move
            if move < -dtheta - 1e-6:
                if not self.blocked:
                    events.append("block")
                    self.shake = 0.25
                self.blocked = True
                self.omega = 0.0
        return events

    def tip(self):
        r = self.rr + self.h * self.frac_top(self.a)
        return (self.c[0] + 2, self.c[1] - r)

    def anchors(self):
        tx, ty = self.tip()
        return {self.names[0]: self.c, self.names[1]: ((tx + self.pivot[0]) / 2 + 6, (ty + self.pivot[1]) / 2 - 2)}

    def draw(self, d, show):
        cx, cy = self.c
        if self.shake:
            cx += 1 if int(self.shake * 40) % 2 else -1
        pts, tooth = [], 2 * math.pi / self.n
        for k in range(self.n):
            for s in range(6):
                f = s / 5 * 0.97
                pts.append(pt(cx, cy, self.rr + self.h * f, self.a + (k + f) * tooth))
        d.polygon(pts, fill=P.ORANGE, outline=P.INK)
        circle(d, cx, cy, self.rr * 0.6, P.shade(P.ORANGE, 0.8))
        for k in range(3):
            hx, hy = pt(cx, cy, self.rr * 0.35, self.a + k * 2 * math.pi / 3)
            circle(d, hx, hy, 3, P.INK, P.INK)
        tx, ty = self.tip()
        px, py = self.pivot
        d.polygon([(px - 6, py - 4), (px + 6, py + 4), (tx + 1, ty + 1), (tx - 3, ty - 2)], fill=P.TEAL, outline=P.INK)
        circle(d, px, py, 5, P.STEEL, P.INK)
        circle(d, px, py, 1, P.INK, P.INK)
        for i in range(6):  # the spring that keeps the pawl pressed down
            d.line([(px + 8 + i * 3, py - 14 + (4 if i % 2 else 0)), (px + 11 + i * 3, py - 14 + (0 if i % 2 else 4))],
                   fill=P.STEEL, width=1)


# ---------------------------------------------------------------- slider-crank
class SliderCrank(Mechanism):
    """Crank, connecting rod and piston. x = r cos t + sqrt(L^2 - r^2 sin^2 t)."""

    def __init__(self, params):
        super().__init__(params)
        self.r, self.L = 24.0, 78.0
        self.c = (CX, 266)
        self.t = 0.0  # crank angle from top dead centre, clockwise
        self.names = params.get("names", ["PISTON", "CRANK", "ROD"])
        self.cast = {self.names[0]: P.STEEL, self.names[1]: P.ORANGE, self.names[2]: P.YELLOW}
        self.prev_y = None
        self.vel = 0.0
        self.firing = 0.0

    def piston_y(self, t):
        return self.c[1] - (self.r * math.cos(t) + math.sqrt(self.L ** 2 - (self.r * math.sin(t)) ** 2))

    def advance(self, dtheta):
        events = []
        before = self.t % (2 * math.pi)
        self.t += dtheta
        after = self.t % (2 * math.pi)
        if getattr(self, "action", "") == "fire" and after < before:  # crossed TDC
            events.append("fire")
            self.firing = 0.18
        return events

    def step(self, dt):
        ev = super().step(dt)
        y = self.piston_y(self.t)
        if self.prev_y is not None and dt > 0:
            self.vel = abs(y - self.prev_y) / dt
        self.prev_y = y
        self.firing = max(0.0, self.firing - dt)
        return ev

    def pin(self):
        return (self.c[0] + self.r * math.sin(self.t), self.c[1] - self.r * math.cos(self.t))

    def anchors(self):
        py = self.piston_y(self.t)
        pin = self.pin()
        return {self.names[0]: (CX, py), self.names[1]: (self.c[0] - 14, self.c[1] + 12),
                self.names[2]: ((pin[0] + CX) / 2, (pin[1] + py + 12) / 2)}

    def draw(self, d, show):
        cx, cy = self.c
        top, bottom = 138, 232
        d.rectangle([cx - 25, top - 6, cx + 25, top], fill=P.STEEL_D, outline=P.INK)  # head
        d.rectangle([cx - 2, top - 14, cx + 2, top - 6], fill=P.WHITE, outline=P.INK)  # spark plug
        d.rectangle([cx - 25, top, cx - 21, bottom], fill=P.STEEL_D, outline=P.INK)
        d.rectangle([cx + 21, top, cx + 25, bottom], fill=P.STEEL_D, outline=P.INK)
        d.rectangle([cx - 20, top + 1, cx + 20, bottom], fill=P.shade(P.SKY0, 0.8))
        py = self.piston_y(self.t)
        if self.firing:
            for i in range(14):
                fx = cx - 18 + (i * 7) % 36
                fy = top + 2 + (i * 5) % max(4, int(py - 12 - top - 3))
                d.rectangle([fx, fy, fx + 3, fy + 3], fill=P.YELLOW if i % 3 else P.ORANGE)
        pin = self.pin()
        thick_line(d, (cx, py), pin, 5, P.YELLOW)
        d.rectangle([cx - 19, py - 12, cx + 19, py + 12], fill=P.STEEL, outline=P.INK)
        for ry in (-8, -4):
            d.line([(cx - 19, py + ry), (cx + 19, py + ry)], fill=P.STEEL_D)
        circle(d, cx, py + 6, 3, P.STEEL_D)
        circle(d, cx, cy, 34, P.ORANGE)
        circle(d, cx, cy, 6, P.STEEL_D)
        circle(d, pin[0], pin[1], 4, P.STEEL_D)
        if "speed" in show:  # piston speed meter: zero at the ends, fastest mid-stroke
            vmax = self.r * self.base * abs(self.omega or 1) * 1.05 + 1e-6
            h = int(min(1.0, self.vel / vmax) * 80)
            d.rectangle([cx + 40, 150, cx + 50, 232], fill=P.INK)
            d.rectangle([cx + 41, 231 - h, cx + 49, 231], fill=P.GREEN if h > 55 else P.YELLOW)


# ---------------------------------------------------------------- cam + follower
class Cam(Mechanism):
    """A lobed cam lifts a follower that opens a valve. Lift follows r(phi) at the contact point."""

    def __init__(self, params):
        super().__init__(params)
        self.r0, self.lift = 24.0, float(params.get("lift", 20))
        self.c = (CX, 258)
        self.a = 0.0
        self.names = params.get("names", ["CAM", "FOLLOWER"])
        self.cast = {self.names[0]: P.PURPLE, self.names[1]: P.STEEL}

    def radius(self, phi):
        return self.r0 + self.lift * max(0.0, math.cos(phi)) ** 2

    def advance(self, dtheta):
        self.a -= dtheta
        return []

    def tip_y(self):
        return self.c[1] - self.radius(math.pi / 2 - self.a)

    def anchors(self):
        return {self.names[0]: (self.c[0], self.c[1] + 4), self.names[1]: (CX + 1, self.tip_y() - 34)}

    def draw(self, d, show):
        cx, cy = self.c
        pts = [pt(cx, cy, self.radius(i / 64 * 2 * math.pi), self.a + i / 64 * 2 * math.pi) for i in range(64)]
        tip = self.tip_y()
        top = tip - 70
        lifted = (self.c[1] - self.r0 - tip) / self.lift  # 0 on the base circle, 1 at the top of the lobe
        d.rectangle([cx - 30, 132, cx + 30, 143], fill=P.BLD1, outline=P.INK)  # the door frame it pushes
        d.rectangle([cx - 14, 134, cx + 14, 141], fill=P.YELLOW if lifted > 0.5 else P.INK)  # lights up when open
        d.rectangle([cx - 22, 196, cx - 8, 202], fill=P.STEEL_D, outline=P.INK)  # guide
        d.rectangle([cx + 8, 196, cx + 22, 202], fill=P.STEEL_D, outline=P.INK)
        d.rectangle([cx - 4, top, cx + 4, tip - 3], fill=P.STEEL, outline=P.INK)  # stem
        d.rectangle([cx - 16, top, cx + 16, top + 5], fill=P.STEEL, outline=P.INK)  # valve plate
        circle(d, cx, tip - 3, 4, P.STEEL_D)
        d.polygon(pts, fill=P.PURPLE, outline=P.INK)
        circle(d, cx, cy, 4, P.STEEL_D)
        hx, hy = pt(cx, cy, self.r0 * 0.55, self.a)
        circle(d, hx, hy, 2, P.INK, P.INK)


# ---------------------------------------------------------------- belt drive
def tangents(c1, r1, c2, r2, crossed):
    dx, dy = c2[0] - c1[0], c2[1] - c1[1]
    dist = math.hypot(dx, dy)
    th = math.atan2(dy, dx)
    al = math.acos(((r1 + r2) if crossed else (r1 - r2)) / dist)
    out = []
    for s in (1, -1):
        ph = th + s * al
        p1 = (c1[0] + r1 * math.cos(ph), c1[1] + r1 * math.sin(ph))
        k = -1 if crossed else 1
        p2 = (c2[0] + k * r2 * math.cos(ph), c2[1] + k * r2 * math.sin(ph))
        out.append((p1, p2))
    return out


class Belt(Mechanism):
    """Two pulleys on one belt: same belt speed, so w2 = w1 * r1 / r2. Crossing the belt reverses w2."""

    def __init__(self, params):
        super().__init__(params)
        self.c1, self.r1 = (CX - 50, 262), 18.0
        self.c2, self.r2 = (CX + 40, 170), 36.0
        self.a1 = self.a2 = 0.0
        self.s = 0.0  # belt travel, px
        self.crossed = bool(params.get("crossed", False))
        self.names = params.get("names", ["SMALL PULLEY", "BIG PULLEY", "BELT"])
        self.cast = {self.names[0]: P.ORANGE, self.names[1]: P.TEAL, self.names[2]: P.GREY}

    def set_action(self, action):
        super().set_action(action)
        if action == "cross":
            self.crossed = True
        elif action == "uncross":
            self.crossed = False

    def advance(self, dtheta):
        self.a1 -= dtheta
        self.a2 += (dtheta * self.r1 / self.r2) * (1 if self.crossed else -1)
        self.s += dtheta * self.r1
        return []

    def anchors(self):
        (p1, p2), _ = tangents(self.c1, self.r1, self.c2, self.r2, self.crossed)
        return {self.names[0]: self.c1, self.names[1]: self.c2,
                self.names[2]: ((p1[0] + p2[0]) / 2, (p1[1] + p2[1]) / 2 + 1)}

    def draw(self, d, show):
        segs = tangents(self.c1, self.r1, self.c2, self.r2, self.crossed)
        for c, r in ((self.c1, self.r1), (self.c2, self.r2)):
            circle(d, c[0], c[1], r + 3, P.GREY)
        for a, b in segs:
            thick_line(d, a, b, 3, P.GREY)
        for i, (a, b) in enumerate(segs):  # marks show which way the belt runs
            L = math.hypot(b[0] - a[0], b[1] - a[1])
            ux, uy = (b[0] - a[0]) / L, (b[1] - a[1]) / L
            vx, vy = (a[1] - self.c1[1]) * -1, (a[0] - self.c1[0])  # tangential direction of a clockwise pulley
            sign = 1 if (ux * vx + uy * vy) > 0 else -1
            off = (self.s * sign) % 12
            k = off
            while k < L:
                x, y = a[0] + ux * k, a[1] + uy * k
                d.rectangle([x - 1, y - 1, x, y], fill=P.WHITE)
                k += 12
        for c, r, a, col in ((self.c1, self.r1, self.a1, P.ORANGE), (self.c2, self.r2, self.a2, P.TEAL)):
            circle(d, c[0], c[1], r, col)
            for k in range(3):
                thick_line(d, c, pt(c[0], c[1], r - 3, a + k * 2 * math.pi / 3), 1, P.shade(col, 0.7))
            circle(d, c[0], c[1], 4, P.STEEL_D)


REGISTRY = {"gears": Gears, "ratchet": Ratchet, "slider_crank": SliderCrank, "cam": Cam, "belt": Belt}
