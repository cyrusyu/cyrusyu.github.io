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


# ------------------------------------------------------------------ MILE ZERO
from pathlib import Path  # noqa: E402

import numpy as np  # noqa: E402

from creator.milezero import episode, score, voices, writer  # noqa: E402

SERIES = Path(__file__).resolve().parents[1] / "series" / "mile-zero"
EPISODES = sorted((SERIES / "episodes").glob("*.json"))


@pytest.fixture
def fake_voice(monkeypatch):
    """Stand-in for Kokoro: ~0.07 s of tone per word, so timing math behaves like real speech."""
    def speak(text, voice, model_dir, cache, speed=1.0):
        n = int(len(text.split()) * 0.07 / speed * voices.SR) + 2400
        return (0.3 * np.sin(np.arange(n) / voices.SR * 2 * np.pi * 180)).astype(np.float32)
    monkeypatch.setattr(voices, "speak", speak)


@pytest.mark.parametrize("path", EPISODES, ids=lambda p: p.stem)
def test_bundled_episodes_are_valid(path):
    episode.validate(json.loads(path.read_text()))


@pytest.mark.parametrize("path", EPISODES, ids=lambda p: p.stem)
def test_timeline_shape(path, fake_voice, tmp_path):
    spec = json.loads(path.read_text())
    tl, stems = episode.build(spec, tmp_path, tmp_path)
    assert tl["shots"][0]["t0"] == 0 and all(a["t1"] == b["t0"] for a, b in zip(tl["shots"], tl["shots"][1:]))
    assert any(e["type"] == "chime" for e in tl["events"])           # the machine's signature chime
    assert sum(e["type"] == "counter_tick" for e in tl["events"]) == 1
    assert len(tl["env"]["MACHINE"]) >= int(tl["duration"] * tl["fps"])
    audio = episode.mix(stems)
    assert np.isfinite(audio).all() and 0.5 < np.max(np.abs(audio)) <= 0.9
    ass = episode.captions(spec, stems, tmp_path / "c.ass").read_text()
    assert f"CUSTOMER #{spec['customer_no'] + 1:03d}" in ass           # end card teases the next customer


def test_validate_catches_bad_scripts():
    spec = json.loads(EPISODES[0].read_text())
    for mutate in (lambda s: s["beats"].append({"say": "STRANGER", "text": "hi"}),
                   lambda s: s["beats"].append({"event": "explode"}),
                   lambda s: s["beats"].insert(1, {"say": "MACHINE", "text": "x", "shot": "drone"}),
                   lambda s: s.update(beats=[b for b in s["beats"] if b.get("event") != "dispense"]),
                   lambda s: s["beats"].pop(0)):
        bad = json.loads(json.dumps(spec))
        mutate(bad)
        with pytest.raises(episode.SpecError):
            episode.validate(bad)


def test_signature_sounds_are_stable():
    """The chime and theme are the brand: they must come out identical every render."""
    assert np.allclose(score.chime(), score.chime())
    assert np.allclose(score.theme_end(), score.theme_end())
    assert [m for m, _ in score.MOTIF[:3]] == [74, 81, 80]


def test_machine_voice_fx_keeps_level():
    x = np.sin(np.arange(24000) / 24000 * 2 * np.pi * 220).astype(np.float32) * 0.5
    y = voices.machine_fx(x)
    assert len(y) == len(x) and 0.85 < np.max(np.abs(y)) <= 0.91


def test_writer_converts_and_validates(cfg, monkeypatch, tmp_path):
    (tmp_path / "s" / "episodes").mkdir(parents=True)
    (tmp_path / "s" / "bible.md").write_text("bible")
    (tmp_path / "s" / "episodes" / EPISODES[0].name).write_text(EPISODES[0].read_text())
    beat = lambda kind, **k: {"kind": kind, "who": "", "text": "", "event": "", "shot": "", "face": "", "parallel": False,
                              "seconds": 0, "big": False, **k}
    good = {"title": "The Spare Key", "customer": {"name": "ivy", "voice": "af_bella", "arrives": "truck", "outfit": "#111111",
            "pants": "#222222", "skin": "#c68642", "hair": "#000000", "hat": "none", "car": "#ff0000"},
            "item_shape": "key", "item_color": "#ffcc00", "item_slot": "A2",
            "beats": [beat("event", event="arrive", parallel=True, shot="establish"),
                      beat("say", who="MACHINE", text="Customer forty.", face="smile"),
                      beat("event", event="dispense", shot="tray"), beat("say", who="IVY", text="A key?", shot="customer"),
                      beat("say", who="MACHINE", text="Not yet.", big=True)],
            "youtube_title": "t", "description": "d", "instagram_caption": "i", "tiktok_caption": "k"}
    bad = json.loads(json.dumps(good)) | {"beats": [beat("say", who="MACHINE", text="no arrival")]}
    monkeypatch.setattr(writer.planner, "_ask", lambda *a, **k: {"episodes": [bad, good]})
    paths = writer.draft(cfg, tmp_path / "s", 2, log=lambda *_: None)
    assert [p.name for p in paths] == ["038-the-spare-key.json"]
    spec = json.loads(paths[0].read_text())
    assert spec["customer"]["arrives"] == "car"          # only DOT drives the truck
    assert spec["beats"][4] == {"say": "MACHINE", "text": "Not yet.", "big": True}
    episode.validate(spec)
