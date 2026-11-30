"""Instagram Reels via the Instagram API with Instagram Login (professional account required).
Instagram fetches the video from a public URL, so `ready/` must be synced to public storage
(e.g. a Cloudflare R2 or S3 bucket) and `public_base_url` must point at it."""
from __future__ import annotations

import os
import time

import requests

API = "https://graph.instagram.com/v23.0"


def publish(cfg, item: dict, public_url: str) -> dict:
    user = cfg.get("platforms.instagram.user_id")
    token = os.environ[cfg.get("platforms.instagram.access_token_env", "IG_ACCESS_TOKEN")]
    r = requests.post(f"{API}/{user}/media", data={
        "media_type": "REELS", "video_url": public_url, "caption": item["captions"]["instagram"][:2200],
        "share_to_feed": "true", "access_token": token}, timeout=60)
    r.raise_for_status()
    container = r.json()["id"]
    for _ in range(60):  # Instagram transcodes before it allows publishing
        s = requests.get(f"{API}/{container}", params={"fields": "status_code", "access_token": token}, timeout=30)
        s.raise_for_status()
        code = s.json().get("status_code")
        if code == "FINISHED":
            break
        if code in ("ERROR", "EXPIRED"):
            raise RuntimeError(f"Instagram processing failed: {s.json()}")
        time.sleep(10)
    else:
        raise TimeoutError("Instagram is still processing after 10 minutes")
    p = requests.post(f"{API}/{user}/media_publish", data={"creation_id": container, "access_token": token}, timeout=60)
    p.raise_for_status()
    return {"id": p.json()["id"]}
