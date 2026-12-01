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

## MILE ZERO: the 3D story series

`series/mile-zero/` holds a serialized short-form show. On an empty highway at night stands a vending
machine that sells what you can't buy anywhere else, and every item costs one coin with your face on it.
Episodes are numbered by customer (`#037`, `#038`, ...), run 35–55 seconds, and end on a cliffhanger.

- `bible.md` is the series bible: the characters, the rules of the world, the season arc and the secret
  (for writers only).
- `episodes/*.json` are scripts: who arrives, what they buy, and every line, event and camera shot.

Everything is generated locally and for free:

| Piece | How |
|---|---|
| 3D | Three.js in headless Chromium (`renderer/`): a low-poly set, characters, vehicles and 14 camera shots |
| Voices | Kokoro-82M (Apache-2.0, commercial use allowed). The machine's voice gets its own speaker-in-a-box treatment |
| Music + sound | Synthesised in `creator/milezero/score.py`: the theme, the machine's three-note chime, "ka-chunk", the counter tick |
| Captions | Burned in: amber for the machine, white for the customer, plus a "CUSTOMER #038" end card |

```sh
(cd renderer && npm install && npx playwright install chromium)   # one time
python -m creator setup-voices                                     # one time, ~120 MB
python -m creator render-episodes                                  # render new scripts into the review queue
python -m creator draft-episodes --count 5                         # Claude writes the next 5 (a few cents)
```

Rendering uses your GPU when you set `MZ_GPU=1`; without a GPU it falls back to software rendering,
which is several times slower but works anywhere. To skip API costs, paste `bible.md` and the latest
episode into Claude chat and ask for the next JSON file.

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
