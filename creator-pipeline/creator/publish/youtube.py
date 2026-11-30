"""YouTube upload with scheduled release (YouTube itself flips the video public at publishAt).

Heads-up: an API project that has not passed YouTube's compliance audit can only upload PRIVATE
videos. Apply once (free) at https://support.google.com/youtube/contact/yt_api_form. Until then set
`platforms.youtube.unaudited: true` and the pipeline uploads private drafts; you press Publish in Studio."""
from __future__ import annotations

from pathlib import Path

SCOPES = ["https://www.googleapis.com/auth/youtube.upload", "https://www.googleapis.com/auth/youtube"]


def _service(cfg):
    from google.auth.transport.requests import Request
    from google.oauth2.credentials import Credentials
    from google_auth_oauthlib.flow import InstalledAppFlow
    from googleapiclient.discovery import build

    token = cfg.path("platforms.youtube.token")
    creds = Credentials.from_authorized_user_file(str(token), SCOPES) if token.exists() else None
    if creds and creds.expired and creds.refresh_token:
        creds.refresh(Request())
    if not creds or not creds.valid:
        flow = InstalledAppFlow.from_client_secrets_file(str(cfg.path("platforms.youtube.client_secrets")), SCOPES)
        creds = flow.run_local_server(port=0)
    token.parent.mkdir(parents=True, exist_ok=True)
    token.write_text(creds.to_json())
    return build("youtube", "v3", credentials=creds)


def login(cfg) -> None:
    _service(cfg)
    print("YouTube authorized; token saved.")


def upload(cfg, item: dict, video: Path, publish_at_iso: str) -> dict:
    from googleapiclient.http import MediaFileUpload

    yt = _service(cfg)
    unaudited = bool(cfg.get("platforms.youtube.unaudited", True))
    status = {"privacyStatus": "private",
              "selfDeclaredMadeForKids": bool(cfg.get("platforms.youtube.made_for_kids", False)),
              "containsSyntheticMedia": False}
    if not unaudited:
        status["publishAt"] = publish_at_iso  # requires privacyStatus=private; YouTube releases it
    body = {
        "snippet": {
            "title": item["title"][:100],
            "description": item["description"][:5000],
            "tags": item.get("tags", [])[:15],
            "categoryId": str(cfg.get("platforms.youtube.category_id", "28")),
        },
        "status": status,
    }
    media = MediaFileUpload(str(video), chunksize=8 * 1024 * 1024, resumable=True)
    request = yt.videos().insert(part="snippet,status", body=body, media_body=media)
    response = None
    while response is None:
        _, response = request.next_chunk()
    video_id = response["id"]
    thumb = item.get("thumbnail")
    if item["kind"] == "long" and thumb and Path(thumb).exists():
        from googleapiclient.http import MediaFileUpload as MFU
        try:
            yt.thumbnails().set(videoId=video_id, media_body=MFU(thumb)).execute()
        except Exception as e:  # custom thumbnails need a phone-verified channel; not fatal
            print(f"thumbnail skipped: {e}")
    return {"id": video_id, "url": f"https://youtu.be/{video_id}",
            "note": "private draft: publish it in Studio" if unaudited else f"releases {publish_at_iso}"}
