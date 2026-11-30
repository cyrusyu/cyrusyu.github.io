import json
import subprocess
import threading
import urllib.request
from datetime import datetime
from types import SimpleNamespace
from zoneinfo import ZoneInfo

import pytest
import yaml

from conftest import fake_transcript
from creator import pipeline, plan, render, review, schedule
from creator.queue import APPROVED, PENDING, PUBLISHED, REJECTED, Queue

TZ = ZoneInfo("America/Toronto")


def probe(path):
    r = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
                        "stream=width,height", "-of", "json", str(path)], capture_output=True, text=True, check=True)
    s = json.loads(r.stdout)["streams"][0]
    return s["width"], s["height"]


def test_render_short_is_vertical_with_captions(sample_video, tmp_path):
    tr = fake_transcript(40)
    out = render.render_short(sample_video, tr, 5.0, 27.0, tmp_path / "s.mp4")
    assert probe(out) == (1080, 1920)
    assert abs(render.probe_duration(out) - 22.0) < 0.5
    assert out.with_suffix(".jpg").exists()
    assert "Dialogue:" in out.with_suffix(".ass").read_text()


def test_caption_chunks_are_relative_and_short():
    chunks = render.caption_chunks(fake_transcript(30), 10.0, 20.0)
    assert chunks[0][0] == 0.0
    assert all(len(text.split()) <= 3 for _, _, text in chunks)
    assert all(b <= 10.0 for _, b, _ in chunks)


def test_clamp_clip_snaps_and_drops():
    tr = fake_transcript(120)
    c = plan.clamp_clip({"start": 11.2, "end": 44.0}, tr, 20, 58)
    assert (c["start"], c["end"]) == (10.0, 45.0)
    assert plan.clamp_clip({"start": 100, "end": 200}, tr, 20, 58)["end"] - 100 <= 58
    assert plan.clamp_clip({"start": 110, "end": 120}, tr, 20, 58) is None  # can't reach 20 s


def test_next_slot_skips_taken_and_respects_long_form_days(cfg):
    now = datetime(2026, 12, 1, 9, 0, tzinfo=TZ)  # a Tuesday
    first = schedule.next_slot(cfg, set(), "short", now)
    assert first == datetime(2026, 12, 1, 12, 30, tzinfo=TZ)
    second = schedule.next_slot(cfg, {first.isoformat()}, "short", now)
    assert second == datetime(2026, 12, 1, 18, 30, tzinfo=TZ)
    assert schedule.next_slot(cfg, set(), "long", now).weekday() == 5  # Saturday


def test_matching_sponsors_by_topic():
    sponsors = [{"brand": "A", "fits": ["pcb"]}, {"brand": "B", "fits": ["3d printing"]}]
    assert [s["brand"] for s in plan.matching_sponsors(sponsors, ["PCB design", "robotics"])] == ["A"]


def test_ask_uses_structured_output_and_fallbacks(cfg, monkeypatch):
    seen = {}

    def create(**kw):
        seen.update(kw)
        return SimpleNamespace(stop_reason="end_turn", content=[SimpleNamespace(type="text", text='{"subject":"s","body":"b"}')])

    fake = SimpleNamespace(beta=SimpleNamespace(messages=SimpleNamespace(create=create)))
    monkeypatch.setattr(plan, "_client", lambda: fake)
    assert plan._ask(cfg, "hi", plan.PITCH_SCHEMA) == {"subject": "s", "body": "b"}
    assert seen["model"] == "claude-opus-5-5"
    assert seen["fallbacks"] == "default"
    assert seen["output_config"]["format"]["type"] == "json_schema"


def test_ask_raises_on_refusal(cfg, monkeypatch):
    fake = SimpleNamespace(beta=SimpleNamespace(messages=SimpleNamespace(
        create=lambda **kw: SimpleNamespace(stop_reason="refusal", content=[]))))
    monkeypatch.setattr(plan, "_client", lambda: fake)
    with pytest.raises(RuntimeError):
        plan._ask(cfg, "hi", plan.PITCH_SCHEMA)


def test_ingest_to_approval_to_handoff(cfg, sample_video, monkeypatch, tmp_path):
    """End to end with Claude and Whisper stubbed: drafts appear, approve schedules, publish hands off."""
    cfg.raw["platforms"]["tiktok"]["enabled"] = True
    (tmp_path / "sponsors.yaml").write_text(yaml.safe_dump([{"brand": "PCB Co", "contact": "x@pcb.co", "fits": ["pcb"]}]))
    tr = fake_transcript(40)
    monkeypatch.setattr(pipeline.transcribe, "transcribe", lambda *a, **k: tr)
    clip = {"start": 5, "end": 30, "hook": "h", "youtube_title": "I built a robot arm", "description": "d",
            "instagram_caption": "ig", "tiktok_caption": "tt", "hashtags": ["#robotics"], "why": "w"}
    monkeypatch.setattr(pipeline.planner, "plan_video", lambda *a, **k: {
        "topics": ["pcb"], "shorts": [clip],
        "long_form": {"titles": ["T1", "T2", "T3"], "description": "D", "chapters": [{"t": 0, "label": "Intro"}],
                      "tags": ["x"], "thumbnail_text": "ARM"}})
    monkeypatch.setattr(pipeline.planner, "draft_pitch", lambda *a, **k: {"subject": "Collab?", "body": "Hi"})

    items = pipeline.ingest(cfg, sample_video, log=lambda *_: None)
    assert [i["kind"] for i in items] == ["short", "long", "pitch"]
    q = Queue(cfg.dirs()["queue"])
    assert len(q.all(PENDING)) == 3

    short = pipeline.approve(cfg, q, items[0]["id"], {"title": "Edited title", "captions": {"tiktok": "edited tt"}})
    assert short["status"] == APPROVED and short["title"] == "Edited title" and short["publish_at"]
    pitch = pipeline.approve(cfg, q, items[2]["id"])
    q.update(items[1]["id"], status=REJECTED)

    pipeline.publish_due(cfg, log=lambda *_: None)
    short, pitch = q.get(items[0]["id"]), q.get(items[2]["id"])
    assert short["status"] == PUBLISHED  # youtube+instagram disabled in the fixture, tiktok handed off
    assert (cfg.dirs()["ready"] / "tiktok").glob("*.mp4")
    txt = next((cfg.dirs()["ready"] / "tiktok").glob("*.txt")).read_text()
    assert txt.strip() == "edited tt"
    eml = next((cfg.dirs()["ready"] / "emails").glob("*.eml")).read_text()
    assert "X-Unsent: 1" in eml and "x@pcb.co" in eml
    assert q.get(items[1]["id"])["status"] == REJECTED


def test_review_server_rejects_cross_site_posts(cfg):
    q = Queue(cfg.dirs()["queue"])
    item = q.add({"kind": "pitch", "title": "p", "sponsor": "S", "subject": "s", "body": "b"})
    server = review.serve(cfg, 0)
    port = server.server_address[1]
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        def post(ctype, host="127.0.0.1"):
            req = urllib.request.Request(f"http://127.0.0.1:{port}/api/items/{item['id']}", method="POST",
                                         data=b'{"action":"approve"}', headers={"Content-Type": ctype, "Host": host})
            try:
                return urllib.request.urlopen(req).status
            except urllib.error.HTTPError as e:
                return e.code

        assert post("text/plain") == 403             # a "simple" cross-site form post
        assert post("application/json", "evil.example") == 403  # DNS rebinding
        assert q.get(item["id"])["status"] == PENDING
        assert post("application/json") == 200
        assert q.get(item["id"])["status"] == APPROVED
        page = urllib.request.urlopen(f"http://127.0.0.1:{port}/").read().decode()
        assert "Review queue" in page
        bad = urllib.request.Request(f"http://127.0.0.1:{port}/media/%2Fetc%2Fpasswd")
        with pytest.raises(urllib.error.HTTPError):
            urllib.request.urlopen(bad)
    finally:
        server.shutdown()
