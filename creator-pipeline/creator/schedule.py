"""Pick the next free posting slot so approved items spread out instead of dumping at once."""
from __future__ import annotations

from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"]


def next_slot(cfg, taken: set[str], kind: str, now: datetime | None = None) -> datetime:
    tz = ZoneInfo(cfg.get("schedule.timezone", "America/Toronto"))
    now = (now or datetime.now(tz)).astimezone(tz)
    slots = [tuple(map(int, s.split(":"))) for s in cfg.get("schedule.slots", ["12:30", "18:30"])]
    long_days = {d.lower()[:3] for d in cfg.get("schedule.long_form_days", ["sat"])}
    earliest = now + timedelta(minutes=20)  # leave time for upload and processing
    for day in range(0, 120):
        date = (now + timedelta(days=day)).date()
        if kind == "long" and DAYS[date.weekday()] not in long_days:
            continue
        for h, m in slots:
            t = datetime(date.year, date.month, date.day, h, m, tzinfo=tz)
            if t >= earliest and t.isoformat() not in taken:
                return t
    raise RuntimeError("no free slot in the next 120 days")
