# Saved recording → organized clip drafts

Content Machine provides the default pipeline and agent tools; your chosen styles and editorial decisions remain yours. This is local processing with the optional desktop companion. No cloud transcription subscription is enabled.

## Data first, agent-directed editing

Interviews, reactions and product demos share the same contract: preserve the full playable tracks and `session.json` with participant identities, track offsets, durations, exports and captured preferences. Generate measured transcript JSON early, before selecting moments or rendering captions. The running companion already transcribes first; an agent working directly can use `transcribe-local` on each speaker's saved audio with the installed runtime. Preserve per-speaker words, timestamps and confidence, and align the combined transcript to recording seconds using the saved offsets. Never replace measured timings with evenly spaced guesses.

The agent then reads the JSON, inspects the actual video, and chooses the edit: coherent tutorials, highlights, alternate layouts, platform captions or another useful output. Product demos add the screen track and optional app sound; reactions add their source-visit feedback. These are context for editorial decisions, not restrictions on creativity. Keep originals intact and save the edit recipe alongside its derived files.

The built-in selector and renderer are optional starting points. Their interval, duration and layout limits apply to those helpers, not to an agent's custom FFmpeg workflow. Agents can use installed media tools to assemble multi-interval edits and then package finished files through the existing delivery tools. Preserve accurate source references, genuine word timing, the user's style and the ordinary upload/scheduling approval gates. No transcript or custom edit can be promised until its runtime/tools are available and its output is verified.

## First setup

1. Download the companion from **Clips → Download companion**. Install Node.js LTS and install the downloaded npm package. Guests need no download.
2. Configure a scoped connector profile using interactive `itsends setup --profile YOUR_PROFILE`. Assets need content:read/write; speedy Calendar drafts additionally need schedule:read/write and connections:read. Never put credentials in command lines.
3. Run `itsends doctor-local`. FFmpeg **and ffprobe**, ASS captions, H.264/AAC, a font and ZIP/unzip are important. See [all dependencies and platform installation](LOCAL_COMPANION.md).
4. Install the optional local speech/rendering runtime explicitly:

```bash
itsends setup-local --install-missing --with-renderer --with-transcription --model small
itsends watch-recordings --directory '/absolute/path/to/recordings'
```

Setup reuses complete FFmpeg installations. Small favors transcription accuracy over speed; tiny/base are alternatives for lighter desktops. Setup downloads software and a model; subsequent speech recognition is offline. On the tested Mac, the small-model runtime/cache occupies about 697 MB; actual space varies. CPU processing speed depends on hardware, language and recording duration.

Keep the watcher running. It processes future saved takes in this exact folder. It ignores already completed recordings on its first start and never touches an active or interrupted take. An interrupted one can become clips when somebody asks for it by name (`prepare_recording_clips`, companion 0.90.0). The browser must have selected the same folder. `--once` drains the eligible queue and exits; `--include-existing` explicitly includes older eligible takes; `--retry` gives failed jobs one retry per invocation. After a crashed process, verify it has stopped before removing `.clip-companion/watch.lock`. Retrying never clears uncertain uploads automatically. This is a foreground companion, not a silently installed startup service.

## Save, process, review

Save first commits playable files, verifies them and registers the recording with the API. Only then does local `session.json.delivery.readyForClips` become true. The companion checks access to the registered session, queues the take, then:

1. Transcribes each person's separate audio using cached Whisper and the **name entered in the interview invitation**. For reactions, set your speaker name in Clips defaults.
2. Saves speaker transcript JSON with measured word times and confidence; aligns it with each track's recorded offset. Also saves combined `word-transcript.json` in recording seconds.
3. Suggests non-overlapping, sentence-bounded 15–90 second excerpts. Reaction excerpts stay inside finished, unskipped source visits. These are **automatic draft suggestions**, not guaranteed highlights or factual summaries. An agent should inspect the source and refine them.
4. Renders 9:16 and 16:9 H.264 MP4s with 48 kHz AAC and word-timed captions. Interviews support up to four camera tiles; reactions include source and speaker. ASR is not forced alignment and does not justify cutting every alleged filler word.
5. Builds the [standard delivery](CLIP_DELIVERY.md): ALL CLIPS/NN_slug with both formats, platform CAPTION.txt and TRANSCRIPT.txt; nested ALL CLIPS/BY SPEAKER; SOURCE, WORK, host posting plan/manifest and clean verified recipient ZIPs. A measured combined transcript also gets readable FULL TRANSCRIPT.txt in SOURCE. Raw audio and full transcript JSON remain local. Per-clip `.words.json` travels with the delivered clip and speaker folders.
6. Syncs both formats into private **Clips** and **Assets**, with speaker names, captions, clip transcript excerpts, source intervals and style metadata. Uploading a clip therefore also sends its caption/transcript excerpt to your private platform asset; it does not upload complete source recordings/transcripts or room encryption keys.

Clips groups each recording, filters by speaker, switches formats and copies exact platform captions. **Connect local companion** proves browser access to the same recordings folder before showing local queue progress and the absolute delivery path. It does not give websites an unrestricted filesystem endpoint. Actual completed render counts drive progress; transcription starts as a stage because Whisper does not provide a precise overall percentage. Processing continues when the Studio tab closes as long as the desktop companion stays running.

Failures remain visible in `.clip-companion/queue.json`; originals/recovery data stay intact. A lost upload response blocks resending until its existing asset is reconciled in `WORK/clips-sync.json`. Do not remove that uncertainty and upload duplicates. A stalled render is retried locally from its workspace; nothing publishes.

## Your style and your agent

**Clips → Clip style & automation** sets per-browser defaults for future takes: automatic preparation on/off, reaction speaker name, maximum draft count, brand label, caption colors and words per line, varied or fixed palettes, and a local image. Defaults vary ember/teal/violet/midnight backgrounds across excerpts; a custom image intentionally overrides the palette. Camera virtual backgrounds and rendered clip backgrounds are separate choices.

The captured defaults live in each take's `session.json.delivery.style`; a custom image is copied into the take at recording start, so later preference changes cannot alter that take. Local recipe files are editable and the finalizer also accepts already finished custom renders. You are free to change layouts, fonts, images, captions or the renderer itself. The built-in preset is a starting point, not a closed template system.

For stronger editorial choices, start from `clip-work/render-recipe.json`, save an edited `clip-work/reviewed-recipe.json`, and use local MCP **prepare_recording_clips** with the exact recording folder (`sync` defaults false). Keep `recordingId`, mode and saved participants unchanged. Use non-overlapping source intervals, ASCII lowercase slugs, an honest title, meaningful `answerGroup`/`story`, reason, full transcript, exact platform captions and carrying speaker IDs. The tool replaces `words` with measured source words for your selected intervals. Correct recognition errors in the speaker transcript JSON before rendering; retain timing/confidence and do not invent speech. A reviewed recipe takes precedence over heuristic selection. A changed selection/style produces a separate revision package, preserving earlier deliveries and drafts rather than silently replacing posted files. Long takes are best run through the CLI watcher because some MCP clients impose short timeouts.

Every finished render must end in the delivery finalizer. Use **sync_clip_package** to upload both formats without scheduling. Existing **import_clip_package** imports an explicitly reviewed posting plan with human-selected dates/accounts. These are local CLI/MCP tools; browser WebMCP does not get local file paths or transcription access. Restart the MCP connection to discover new tools. For an already imported delivery, sync reuses the verified import receipt and enriches those private assets in place; it does not duplicate files or Calendar drafts.

## Post the finished clips everywhere

Say "Post my new clips" to your AI. It writes a caption for every platform and plans each clip on all your connected accounts: [how it works](CLIP_DELIVERY.md#from-finished-clips-to-every-connected-platform-companion-0890). To make it hands-free, let your AI app run that sentence every day.

## Optional speedy scheduling

This works without an AI, so its captions are first drafts made from the spoken words.

Choose exact connected Instagram/X/LinkedIn accounts and comma-separated HH:MM slots in Clips defaults. Set the maximum clip groups per day and turn on **Schedule draft suggestions in the next free slots**. It reads every page of the next year's Calendar before choosing slots in your tenant timezone, avoids occupied account/time pairs, preserves guest limits and spaces same-answer clips by at least three days **within this package**. Different package guest overlap needs editorial review. It does not guess accounts or change your existing schedule.

Its Calendar posts wait for your yes. (Before companion 0.89.0 they could go out by themselves, against this description: automatic posting is the default for new posts and this path did not switch it off.) You review video, wording, timing, trial settings and consent before approval. The current publishing runner cannot publish these new drafts until its ordinary approval/account-consent/provider gates pass. Speedy mode is draft scheduling, not automatic publishing. Existing occupied rows are respected at planning time; concurrent human scheduling can still fill the same slot afterward.

Receipt files preserve exact uploaded assets and draft identities. An exact retry reuses them; edit existing Calendar drafts to change a synced plan rather than importing duplicates. Slot configuration currently belongs to Clips defaults; the general Calendar does not yet have a separate global posting-slot preset.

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
