## Podcast workflow — 2026-11-08T18:50:52+00:00

0.53.0 adds private researched prep cards, live host reading controls, local reviewed full-episode editing, packaging/main publication references and optional exact-recipient guest delivery. [Contracts, privacy, provider access, tests and release state](PODCAST_WORKFLOW.md). Source implementation; deployment receipt recorded separately.

## Calendar update — 0.51.0

Calendar 0.51.0: new exact-account posts created by a human or a connector with schedule:write, approvals:write and publish:execute default to Automatic posting On at their planned time. No per-post review is needed for supported automatic destinations. automaticPosting:false pauses a post; explicit legacy approvalStatus preserves the review workflow. Existing posts, explicit account pauses and the master kill switch keep their prior authority. TikTok still requires creator review; all live provider gates apply. Omit scheduledFor with an exact account and stable idempotencyKey to reserve its next free slot. Five starter times are 09:00, 12:00, 15:00, 18:00 and 21:00 in the account/workspace timezone. get_posting_schedule reads times; analyze_posting_times uses up to 30 recent owned posts and actual metrics where supported; set_posting_schedule saves 1–12 times with IANA timeZone and expectedRevision. Missing metrics use clearly labeled starter times. No automatic paid X history reads. Manual times are never overwritten and existing posts never move. Calendar cards/details expose a one-click Automatic posting switch; update_scheduled_post supports the same isolated automaticPosting boolean with current expectedRevision and idempotencyKey. Turning On needs approval/publishing rights; Off needs schedule:write. Read back the same row. Text, media, checks, history and keyword PDFs load independently; get_calendar_entry section=content is a fast caption read, section=media adds previews, omitted section retains full compatibility. Browser WebMCP remains draft-only. Publishing intent grants no automatic messaging rights.

[Current implementation and operating details](CALENDAR_AUTOMATIC_POSTING.md). Older dated approval-default descriptions below apply to their original release and explicit review workflows.

## Agent feedback fixes — 2026-11-04T16:55:17+00:00

0.48.0: upload_local_asset infers ZIP/PDF/GLB/GLTF/BLEND and supported audio types. canonicalCharacters:["host"] saves the existing metadata key. Canonical file identity and likeness attestation remain enforced. Library rejection messages distinguish unsupported MIME from excessive/empty size. Existing octet-stream ZIP assets are not silently relabelled; explicitly re-upload with application/zip if needed.

macOS Desktop EPERM is a host OS privacy permission, not remote Itsends access. In System Settings → Privacy & Security → Files & Folders enable Desktop/Documents only for the app actually launching the connector, then restart that host. No broad Full Disk Access is enabled by this release. Alternatively create ~/.local/share/itsends/uploads and copy only the chosen file there yourself; retry its exact new path. The companion now names this cause/staging path on EPERM/EACCES; it does not move files or alter permissions automatically.

Agent reads now default to compact status (under 5,000 serialized characters for normal accounts; nextOffset paging) and a bounded guide index. get_connector_guide accepts topic=overview|connections|creative-workspace|operator|security|full, offset and limit≤12000; follow nextOffset. Creative/security/operator topics serve installed maintained documents. get_content_machine_status detail:full remains available explicitly; other callers preserve full server API behavior. The companion package owns these docs: do not assume a Desktop source checkout is current. get_delivery_capabilities and other GET schemas expose only read filters; acquire_episode_transcript required IDs are deduplicated. Restart MCP hosts after installation to rediscover schemas.

# Optional desktop companion setup

Content Machine runs in the browser. The downloadable companion is a small Node.js CLI/MCP npm package. Local clip processing adds tools on your computer; joining an interview, including from a phone, requires no companion. FFmpeg is used for final MP4s, reframing, audio processing and burned-in captions. Browser recording itself uses browser media APIs.

Install a current [Node.js LTS](https://nodejs.org/en/download) first (the connector supports Node 18+). Install the downloaded package, then check local tools without credentials or downloads:

```bash
npm install -g /path/to/companion.tgz
itsends doctor-local
```

From the source checkout, use `node connector/index.cjs` instead of `itsends`. For an agent or support report, `doctor-local --json` reports binary paths and missing capabilities; it reads no credentials, recording contents or transcripts and installs nothing. It exits with status 1 when the media/delivery dependencies are incomplete. `doctor --profile codex` is a separate API/credential check.

## Install and verify

On macOS, install [Homebrew](https://brew.sh) if needed, then run:

```bash
itsends setup-local --install-missing
```

This checks existing tools first. If FFmpeg, ffprobe or required rendering capabilities are missing, it runs `brew install ffmpeg-full`, then checks again. [Homebrew's full build](https://formulae.brew.sh/formula/ffmpeg-full) includes libass for captions and is keg-only; the companion finds its binary directory without replacing another FFmpeg installation or changing your PATH. A healthy installation is reused. Running `setup-local` without `--install-missing` verifies and saves settings without downloading software.

On Debian/Ubuntu, use your package manager, then run the same check:

```bash
sudo apt-get install ffmpeg zip unzip fonts-dejavu-core
itsends setup-local
```

Other Linux distributions need the equivalent packages with libass, drawtext and libx264 enabled. On Windows, choose a full build linked from [FFmpeg's official download page](https://ffmpeg.org/download.html), include both `ffmpeg.exe` and `ffprobe.exe`, and add the binary directory to PATH. ZIP packaging currently requires `zip` and `unzip` executables too; the companion reports missing tools. Linux/Windows installation is guided with platform instructions; `--install-missing` does not run privileged installers on those systems.

For a custom installation or caption font:

```bash
itsends setup-local --ffmpeg /absolute/path/ffmpeg --ffprobe /absolute/path/ffprobe --font /absolute/path/font.ttf
```

The checks verify the `ass`, `drawtext`, `scale`, `overlay` and `loudnorm` filters, H.264 `libx264` and AAC encoders, H.264/VP8/VP9/Opus decoders, ffprobe, ZIP tools and a caption font. A version number alone is insufficient. Selected tool/font paths are saved privately in `~/.solfaia-content-machine/local-tools.json`. The connector's video importer, repository interview renderer and local HeyGen post-processing worker use these settings. Override with `CONTENT_MACHINE_FFMPEG`, `CONTENT_MACHINE_FFPROBE` or `CONTENT_MACHINE_CAPTION_FONT` when needed.

## Other dependencies

| Component | Needed for | Setup |
| --- | --- | --- |
| Node.js / npm | Desktop CLI and MCP | Install Node LTS before the companion. |
| FFmpeg + ffprobe, libass and caption font | Clip exports, captions, video validation | `setup-local`; default fonts are Arial Black on Mac, Arial Bold on Windows, DejaVu Sans Bold on Linux. A licensed custom font can be selected. |
| ZIP + unzip | Shareable clip delivery packages and integrity checks | Built in on macOS; install equivalent tools elsewhere. |
| Python 3.9+ with venv/pip | Optional local rendering/transcription | Install a compatible Python; pass `--python /path/python3`. On Debian/Ubuntu add `python3-venv` and `python3-pip` if needed. |
| NumPy + Pillow | Repository interview renderer | `setup-local --with-renderer`. |
| faster-whisper + selected speech model | Optional saved-track transcription | `setup-local --with-transcription --model base`. |
| Free storage | Original tracks, exports, delivery copies and model cache | Allow for both the source recording and finished formats; check the chosen destination. No fixed space requirement fits every take. |

Both optional Python components can be installed together:

```bash
itsends setup-local --install-missing --with-renderer --with-transcription --model base
```

Python packages use an isolated environment at `~/.itsends/local-transcription/venv` (or inside the existing Solfaia Content Machine directory on upgraded installs). The renderer-only option installs NumPy/Pillow without downloading Whisper. Transcription installs faster-whisper 1.2.1 and the explicitly chosen model. Downloads happen only when these setup commands are run. Tiny/base suit lighter desktops; larger models need more memory and processing time. No CUDA, Docker or cloud API key is required for this local CPU path. See [local transcription](LOCAL_TRANSCRIPTION.md) for accuracy and device limits.

The companion now includes a renderer and saved-take draft queue. After setup, run `itsends watch-recordings --profile YOUR_PROFILE --directory '/absolute/path/to/recordings'` and keep it running. It reuses cached Whisper, writes real word-timed JSON, renders interview/reaction drafts and produces the standard delivery folders. The Clips view exposes style defaults and optional free-slot Calendar draft scheduling. See [saved-take automation](CLIP_AUTOMATION.md) for its explicit startup, review and recovery contract. No clips are approved or published by this pipeline.

## On the customer's own AI cloud computer (0.85.0)

The same companion sets itself up on the Linux computer that comes with a Claude Code, Codex or Grok plan (`itsends cloud-setup`), using the customer's plan instead of itsends compute: [itsends on the customer's own AI cloud computer](CUSTOMER_CLOUD.md).

## The itsends folder: recordings, clips and films (companion 0.88.0)

Everything itsends saves on your computer goes to one folder: **itsends** in your home folder. It is sorted by itself:

- **Meetings**, **Demos** and **Reactions**: each recording has its own folder with date, time and people or title, for example `Meetings/2026-12-22 14.30 · Maria & Anna · recording_…`.
- **Clips**: the short, captioned pieces cut from a recording or from a video of yours.
- **Films**: whole videos that itsends made for you, for example `Films/2026-12-22 · Opening day/Opening day.mp4`.

**Recording in the browser:** the first time you press Record, choose the itsends folder and "Allow on every visit". After that no meeting, demo or reaction asks again. A browser may only write into a folder you chose, so this one step can't be skipped. If you used another folder before, Record offers the itsends folder once, and you can keep yours.

**Finding it:** the companion puts the folder in Finder's **Favorites** or in Windows' **Quick access** once. If you take it out, it stays out. By hand:

- **Mac:** Finder → menu Go → Home → itsends, and drag it into **Favorites**.
- **Windows:** File Explorer → click the address bar, type `%USERPROFILE%`, press Enter → right-click itsends → **Pin to Quick access**.
- Or say to your assistant: "Open my itsends folder" (`open_itsends_folder`), or run `itsends open-folder`.

**Finding one recording:** ask your assistant about something that was said. It finds the moment in Knowledge and opens the recording on your computer, also after you renamed its folder. How the two places fit together: [FILE_ORGANIZATION.md](FILE_ORGANIZATION.md).

**Moving it:** say "Move my itsends folder to my external drive" (`move_itsends_folder`), or run `itsends move-folder --to /path`. On the same disk everything moves at once. To another disk new files go there, and you drag the earlier ones over when you like; nothing is deleted. If you moved the folder yourself to the Desktop, Documents, Movies, Downloads or Pictures, or renamed it, itsends finds it again. If the drive isn't connected, new files go to your home folder until it is back. The browser asks once more after a move.

**Something wrong?** Run `itsends doctor`, or ask your assistant to check itsends. It says where the folder is and remembers a new place.

What stays the same: a clip folder you chose yourself is still used, recordings in any other folder keep their clips in **Studio Clips** next to them, and older files are not moved. If you already have a folder called itsends with your own files in it, the companion leaves it alone and uses `itsends files`. On your AI plan's cloud computer there is no such folder; finished files go to the Library.

## Local clip folder (companion 0.28.2)

Finished clip packages have their own destination, separate from the browser's raw-recording folder. The default is **Clips** in the itsends folder, or `Studio Clips` inside another recordings root watched by the companion. In **Clips → Connect local companion**, select that same recordings folder once. **Local clip folder** then shows the full absolute destination even when the queue is empty, with Copy path, Open in Finder (Open folder on other systems), and Change folder. Change folder offers a native Finder chooser on macOS or an existing absolute writable path. Use default folder resets it. Open in Finder creates the default Studio Clips folder if it has not been used yet; drag it into Finder Favorites for quick access.

The preference is private to this API/tenant on this computer. Other tenants keep their own settings. Future processing jobs capture their destination at startup; a change during rendering does not redirect that job. Existing clip packages are never moved, and raw recording permissions/folders are unchanged. Keep your chosen disk mounted and writable. Another computer needs its own setting.

An authorized local agent can use `get_local_clip_storage {}` to report the exact destination, or `set_local_clip_storage {folderPath:"/absolute/existing/folder"}` to change it to a folder you explicitly choose. `folderPath:null` restores the default. Read requires content:read; change requires content:write. Until the watcher has remembered a recordings root, a default destination may be unknown; pass an explicitly authorized `recordingsDirectory` to the read tool. These tools are local MCP/CLI capabilities, not browser WebMCP tools; restart the MCP connection after updating.

CLI equivalents:

```bash
itsends get-local-clip-storage --profile YOUR_PROFILE
itsends set-local-clip-storage --profile YOUR_PROFILE --folder '/absolute/existing/folder'
itsends set-local-clip-storage --profile YOUR_PROFILE --reset
```

Browser controls require the companion to be running and prove access to the selected recordings folder with a fresh nonce. Exact origin/Host checks protect the local endpoint. Full paths remain on the user's device; do not include them in public posts or logs.

## Persistent reaction runs and existing-video clipping (0.32.0)

Create → Reaction video now collects unused sources into numbered runs. Library & history filters saved reactions and skipped items by run and provider. Done on the final item stops/saves and hands the take to the running local companion; a partial take leaves unused sources for the next run. Agents can read `list_reaction_library`, following `nextOffset`, before appending new original-source material to a draft.

Create → Clip a video uses the optional local companion, installed FFmpeg/ffprobe and Whisper to preserve any chosen local video, save genuine word-timed JSON first, render both formats and platform captions, and optionally upload private clip drafts. MCP `prepare_video_clips` and CLI `clip-video` accept an explicit local path. Linked project context is retained for agent review; automatic selection/style defaults do not interpret arbitrary prose instructions or diarize speakers. Paid cloud containers remain planned. See [Workflow details](REACTION_RUNS_AND_VIDEO_CLIPPING.md).

## Character motion / Movie set source update — 2026-11-05T02:20:21+00:00

The companion gains a free local character-motion kit and shared clip/film captions; Movie set organizes the existing private Library by project, and Assets separates source files from finished work. Optional structured cast/set/voice/camera metadata, q/tag search and explicit stylised-self classification preserve existing scopes, revisions and immutable real-person rights boundaries. Formats can reference the bundled runtime without linking a private project kit across projects. Rendering is local; the server never executes kits. The default-format SQL remains prepared/unapplied. See [current contracts, setup, privacy and acceptance](CHARACTER_MOTION_VIDEOS.md) and [Movie set data/UI flow](MOVIE_SET.md).

## Uses your existing connector (companion 0.54.0, 2026-11-11)

You don't need a separate key for the companion. Without `--profile`, every command uses the connector you already set up for Claude or Codex: `CONTENT_MACHINE_PROFILE` if it is set, otherwise the newest saved profile that has a key. The companion prints which one it used, by name. A wrong `--profile` (for example a copied `YOUR_PROFILE`) lists the names of your saved connectors, never their keys. With no connector at all, it explains the one-time `itsends setup`. MCP servers keep passing `--profile` exactly as before.

```bash
itsends watch-recordings --directory '/absolute/path/to/your/recordings'
```

## Optional itsends.app badge on clips (companion 0.55.0, recorded 2026-11-11T23:50Z)

Owners who want to promote itsends can put a small **itsends.app badge** (the mascot and the address on a dark glass pill) on their clips. It is **off by default**. Add it only when the owner asks.

- **Ask for it as an agent:**
  - Pass `watermark` to `prepare_video_clips`, e.g. `{"enabled": true, "platforms": ["tiktok", "instagram", "youtube"]}`.
  - Or pass `style.watermark`.
  - The optional `opacity` is 0.4–1 (default 0.92).
- **CLI:** `itsends clip-video --file … --watermark`, or `--watermark tiktok,instagram`.
- **In the app:** Clips → clip style → *Add an itsends.app badge to my clips*. It is stored with this device's clip preferences and travels with each take (`delivery.style.watermark`), so finished recordings get it too.
- **Placement** (`watermark.cjs`) is chosen per aspect ratio, so the badge never sits under a platform's own interface or our captions:
  - **9:16** (one file for Reels, TikTok and Shorts): the first spot clear of every chosen platform's top bar, right-hand buttons and bottom caption area, plus our title block and word captions. Today that is the left side at 60 % height.
  - **16:9** (YouTube, X, LinkedIn): bottom-right, above the player controls.
  - **1:1 and 4:5** (feed): bottom-right.
- **Rendering** (`clip-render.py`): the badge is drawn at 3× with Pillow, sized to its text and overlaid last with FFmpeg, after the captions, kept inside a 3 % frame margin.
- **Checks:** `test/watermark.test.mjs` (off by default; no overlap with any platform zone; option reaches the renderer; packaged with the companion). A real 9:16 and 16:9 render was made on the owner's Mac with the companion's FFmpeg (`ffmpeg-full`, which has libass) and inspected frame by frame.

## Self-update (2026-12-07)

Since companion 0.66.0, agents keep the companion current with `update_companion`; see docs/COMPANION_SELF_UPDATE.md.
