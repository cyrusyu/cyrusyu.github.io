"""TikTok: hand-off folder. TikTok's posting API keeps posts private until an app passes TikTok's audit,
which is aimed at public apps, so a personal pipeline drops the finished file + caption where your phone
can reach it (iCloud/Drive/Dropbox-synced ready/tiktok/) and you post it in the app in ~30 seconds."""
from __future__ import annotations

import shutil
from pathlib import Path


def handoff(ready: Path, item: dict, video: Path, when_iso: str) -> dict:
    folder = ready / "tiktok"
    folder.mkdir(parents=True, exist_ok=True)
    stem = f"{when_iso[:16].replace(':', '').replace('T', '_')}_{item['id']}"
    target = folder / f"{stem}.mp4"
    shutil.copy2(video, target)
    (folder / f"{stem}.txt").write_text(item["captions"]["tiktok"] + "\n")
    return {"file": str(target), "post_on": when_iso}
