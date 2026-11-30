# creator-pipeline

You film builds. This turns each video into drafted posts. Nothing goes out until you press **Approve**.

```
workspace/inbox/build.mp4   ──►  transcribe (local Whisper, free)
  (+ build.md notes)              │
                                  ▼
                            Claude drafts: 3–4 Shorts (timestamps, hook, captions per platform),
                            long-form title options / description / chapters, sponsor pitches
                                  │
                                  ▼
                            ffmpeg: 9:16 reframe, burned-in captions, loudness to -14 LUFS
                                  │
                                  ▼
             http://127.0.0.1:8765   ◄── you: Approve / Reject (edit text if you like)
                                  │
                                  ▼
   YouTube: uploaded, released at the next free slot  ·  TikTok: file + caption in ready/tiktok/
   Instagram: published at the slot  ·  Pitches: ready/emails/*.eml (opens as a draft; you hit Send)
```

Your part per video: drop the file in the inbox, then spend about 5 minutes on the review page.

## PARTVILLE: short-form that needs no filming

`episodes/*.json` are scripts for **PARTVILLE**, an 8-bit town where every machine part is a resident
("In this town, the ratchet never looks back."). The renderer draws every frame with code: real
kinematics, pixel faces, a typewriter dialog box, and synthesized chiptune and blips. A 20-second
episode renders in about 4 seconds, costs nothing, and needs no AI video service.

```sh
python -m creator render-episodes                 # render any new scripts into the review queue
python -m creator draft-episodes --count 5        # Claude writes 5 more scripts (~$0.01 each)
python -m creator draft-episodes --ideas "torque wrench, bike derailleur"
```

To skip API costs entirely, ask Claude (chat or Claude Code) to write a spec next to the existing ones.
The format is documented at the top of `creator/eightbit/episode.py`. While `run` is going, new specs
render on their own and show up on the review page.

Mechanisms the renderer can animate: `gears`, `ratchet`, `slider_crank`, `cam`, `belt`. Adding one means
writing one class in `creator/eightbit/mechanisms.py` with its physics, `draw` and `anchors` (where the
faces go).

## One-time setup (about 1–2 hours)

1. **Install** (Python 3.11+, ffmpeg):
   ```sh
   cd creator-pipeline
   python -m venv .venv && source .venv/bin/activate
   pip install -r requirements.txt
   cp config.example.yaml config.yaml && cp sponsors.example.yaml sponsors.yaml
   ```
2. **Claude**: `export ANTHROPIC_API_KEY=...` from console.anthropic.com. One video costs roughly $0.10–0.50.
3. **YouTube**:
   - In Google Cloud Console, create a project, enable *YouTube Data API v3*, and create an OAuth client of type *Desktop app*. Save the JSON as `secrets/youtube_client_secret.json`.
   - Run `python -m creator youtube-login` once.
   - Projects that haven't passed YouTube's audit can **only upload private videos**. Until you're audited, leave `platforms.youtube.unaudited: true` (the default). Each approved video then lands in Studio as a private draft, and making it public is one click there.
   - Apply for the audit with the [API audit form](https://support.google.com/youtube/contact/yt_api_form). It's free and takes a few weeks. Once approved, set `unaudited: false` and YouTube publishes at the scheduled slot by itself.
4. **TikTok**: point a synced folder (iCloud, Drive or Dropbox) at `workspace/ready/tiktok/`. Each approved Short appears there with its caption, and posting takes about 30 seconds in the app. (TikTok's posting API keeps posts private until an app passes TikTok's audit, and that audit is aimed at public apps.)
5. **Instagram** (optional): needs a professional account, a Meta app using *Instagram API with Instagram Login*, and public hosting for the files, because Instagram pulls the video from a URL. Sync `workspace/work/` to a bucket such as Cloudflare R2, then set `public_base_url`, `user_id` and `IG_ACCESS_TOKEN`. If that's too much setup, leave it off and post Reels from the TikTok hand-off folder too.
6. **Sponsors**: fill in `sponsors.yaml` with each brand's creator/partnership email.

## Daily use

```sh
python -m creator run        # leave it running: watches inbox/, serves the review page, publishes on schedule
```

- `build.mp4` is treated as a finished long-form video: it gets a long-form draft, Shorts and pitches.
- `build.raw.mp4` is raw footage: Shorts only.
- `build.md` next to the video holds notes for Claude (what you built, what went wrong, part numbers). Notes make the captions much better.
- `python -m creator status` shows the queue, including anything that failed after 3 tries.

To run it without a terminal window, use launchd (macOS), Task Scheduler (Windows) or a systemd user service, with the command `python -m creator run --no-browser`.

## Guard rails built in

- Clips must come from real transcript timestamps, and they snap to sentence boundaries.
- The prompt bans templated captions and claims the footage doesn't show. This matters because YouTube removes channels it judges "inauthentic" (mass-produced or repetitive content) from the Partner Program.
- The review page only listens on localhost and refuses cross-site requests, so another website can't approve your queue.
- Footage, renders, tokens and `config.yaml` are git-ignored.

## Tests

```sh
pytest -q        # renders a synthetic clip with ffmpeg; Claude and Whisper are stubbed
```
