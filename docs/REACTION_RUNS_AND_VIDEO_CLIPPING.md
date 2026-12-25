# Reaction runs and local video clipping

Reactions now use a persistent library. Preparing new material does not replace unused older drafts. Open **Create → Reaction video** to assemble a numbered run from pending sources. Sources are deduplicated by official provider ID. Sources assigned to another account stay separate; unassigned preparation drafts are included in the selected account's run. At most 200 items enter a run; additional items remain in the library.

Use **Library & history** to browse ready sources and past reactions, filtered by run, X, Instagram, YouTube, reacted, skipped or unfinished. Earlier sessions retain their original source lists and take receipts. Agent access uses `list_reaction_library {offset?, platformAccountId?}`; follow `nextOffset`. This reads saved data and makes no paid provider call.

The desk below the video has the keys in the order you need them (24 Dec 2026): Camera, Mic, **Share tab** (so the video is recorded too), **Tab sound**, Light, Tools, Save folder and Record. The display above them always says the next step. More about the desk.

During recording, **Next** closes the current source's visit and moves forward. On the last item it becomes **Done · save run**. Click when your reaction is finished: it stops once, exports playable files, registers the saved take and hands it to the running local companion. It does not stop at the end of source playback while you may still be talking. The existing companion, FFmpeg, Whisper and upload setup must be running for automatic clips to appear.

Stopping halfway preserves the whole recording. Saved visits containing speech become reacted; skipped, silent, unavailable and untouched items remain eligible for the next run. Skips before recording also appear in history. **Library & history → Prepare next run** carries pending items forward. Recording a stale run containing already reacted sources is refused; prepare a fresh run instead. New preparation while a run is recording never changes its recording snapshot.

Use Moonshots as a discovery feed, then trace announcements and featured footage to their original company or creator, preferably the original X post. Save exact timestamps for video excerpts, date, attribution, a two-sentence brief and reaction angle. Panel commentary is not the default reaction footage. Verify claims and official player availability; do not describe engagement as viral without evidence. Do not pay for research without the owner's saved budget authorization.

## Clip an existing video

1. Install the current optional companion and run `setup-local --with-renderer --with-transcription`. The doctor checks FFmpeg/ffprobe, codec/filter support, fonts, ZIP tools and local Whisper. Setup instructions are in [Local companion](LOCAL_COMPANION.md).
2. Start `watch-recordings --directory /your/recordings`. Keep it running.
3. Open **Create → Clip a video**, connect that same recordings folder and choose a finished video. On macOS the companion shows a native file chooser. Advanced users can enter an absolute local path; other desktop systems can use that field.
4. Choose a content account/project and title. The saved clip style supplies varied backgrounds and caption settings. Linked project instructions and corrections are saved as context for the agent to review. The automatic selector does not interpret arbitrary prose styling instructions; ask the agent to edit the reviewed recipe for bespoke choices.
5. Create drafts. The original is copied/cloned without re-encoding; FFmpeg extracts audio, Whisper creates real word-timed JSON, then the renderer prepares portrait and landscape formats and the standard per-clip/platform-caption/speaker delivery package. The dialog shows progress and the finished folder path. Optional upload adds the drafts to private **Clips**; nothing publishes automatically.

The video must contain an audio track. The default transcript uses one speaker label, **not automatic diarization**. For an interview with multiple speakers, the agent must review participant attribution or use separate speaker tracks. Whisper can mishear names or words; review captions. If a job restarts/fails, its original and intermediate files remain for inspection; do not blindly duplicate imports.

For agents/advanced users:

```sh
node connector/index.cjs clip-video --profile codex --file '/absolute/path/video.mp4' --title 'Product walkthrough' --speaker 'ALEX' --account ACCOUNT_ID --sync
```

MCP: `prepare_video_clips {filePath, title?, speakerName?, platformAccountId?, language?, style?, sync?}`. Long videos may exceed MCP client timeouts: prefer the CLI or browser companion queue. Read the linked project first. The saved `word-transcript.json`, original video, transcript per audio track, recipe and source intervals let an agent select better moments and revise style without inventing timestamps. The generic automatic selector is a starting draft, not editorial judgment.

Clips are made on your own computer.

## Why the ZIP barely shrinks

MP4 video is already compressed. The delivery ZIP uses storage mode (`zip -0`) for speed and unchanged bytes. It groups all clip folders and speaker folders for sending; it is not another video codec. Deflate may compress text, but usually saves little on MP4. A much smaller video requires a smaller resolution/bitrate or more efficient codec, normally involving re-encoding and a quality tradeoff. Prefer a private expiring download link for large packages.
