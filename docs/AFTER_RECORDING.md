# After the recording: from saved take to finished content

connector 0.60.0. Updated 2026-12-04T20:10:00+00:00 after the watch-together test:
guest own copy, LuxASR in pieces, watch-together edit, automatic delivery and the host copy. Updated
2026-12-05T17:23:00+00:00: takes from 5 Dec on record watch together on a steady
2560x1440 track; companion 0.62.0 stops stuck clip renders; 0.63.0 flips tracks marked `mirrored` (Mirror for everyone).

The host's browser saves camera, microphone and call tracks in the chosen take folder. itsends registers the
manifest on the server (`recording_finish`). Each consenting guest's browser can upload a separate, full-quality
original to the host's private storage during the call. The upload can finish after the room closes. The host's
recording of the call may be lower quality. Wait for the guest original to finish before using it.

## Protect the originals

Keep camera masters, guest originals, project files, transcodes, proxies and working renders on the host's
computer. Upload the finished long video, finished clips, images, transcripts, Knowledge and optional finished
audio. A cleanup of local files needs its own permission. Before asking, list each proposed temporary file
by path and size, check the project no longer depends on it and give the total. Preserve originals, final
deliveries, projects, manifests and dependencies. A cloud cleanup decision never authorizes local deletion.

## 1. Know when a take is ready

- `get_after_recording_queue` lists registered takes from the last 14 days that are not finished yet: the take, its
  folder (`folderName/directoryName`), the episode, the spoken language, the guests and the next step. Empty means
  nothing waits.
- When an agent prepares a meeting with `plan_interview_meeting`, the result carries `afterRecording.checkFrom`
  (start time + 60 minutes). If your client can schedule work (Claude Code scheduled tasks, Codex automations, cron),
  schedule a check then, repeat every 20 minutes until the take appears, then stop. Without scheduling, ask the host
  to say "the interview is done".

## 2. Transcribe in the spoken language

- The episode's `language` (for example `lb`) wins over the track language in the take (browsers save `en` or `auto`).
- Luxembourgish: Whisper is weak in `lb`. The best engine is LuxASR (University of Luxembourg, luxasr.uni.lu). Its API is
  open for limited personal use, but building it into another application needs the team's prior permission, so
  itsends does not call it automatically. The host can run it on their own files; `import_take_transcript` then turns a
  LuxASR JSON result into the word-timed transcript the clip tools use (`clip-work/<track>.transcript.json`).
  Its firewall rejects long uploads (a whole 8-minute track was refused on 4 Dec 2026): send pieces of about a minute,
  cut at quiet moments, and add each piece's start time back to its word times.
- The guest's own copy (double-ender, `list_guest_recordings`) is recorded in the guest's browser with picture and voice
  together. Transcribe and cut the guest from it; place it against the host's `guest_audio` by matching the voice
  (a steady offset of about 0.1 s on 4 Dec 2026).
- With in-call transcription enabled, itsends transcribes audio chunks during recording (round 20, 11 Dec 2026): Knowledge → Meetings → Takes, and `search_meeting_transcripts` / `get_meeting_transcript` with the take's `transcriptId`. It is good for finding moments and for notes. For cutting clips, keep using the word-timed transcript of the saved tracks (below), which matches the files exactly.
- **Voice only takes** (round 21, 11 Dec 2026) have no video, so there are no clips: the companion transcribes the voices on this computer, writes `transcript/<title>.md|.txt|.json` into the take folder and files one meeting per conversation. See `VOICE_ONLY_RECORDING.md`.
- Other languages: `prepare_recording_clips {directoryPath, language}` transcribes with the installed local Whisper.

## 3. Edit

- Long form for YouTube: one 16:9 video of the whole conversation (both speakers side by side or switching on the
  speaker), cleaned start and end, chapters, captions burned in or as an SRT, a thumbnail.
- Clips: `prepare_recording_clips` renders captioned drafts in portrait and landscape (15–90 s, sentence-bounded,
  max 8). Follow the account's formats (`list_content_formats`) and the "clips from long form" guide for hooks.
- Watch together: a take that recorded a watched video has `source_video` / `source_audio` and a `sharedVideos`
  timeline in session.json. Since 5 Dec 2026 the watched track is a steady 2560x1440 frame from Record to Stop: the
  video (fitted, black bars) while it was shared and in front, else a dark "No shared video" card. Use `sharedVideos`
  to find the watched windows. Older takes change size when the panel switched, so only cut those inside a watched
  window, and to freeze a frame render that pane on its own first. Layout: the
  watched video fills the top half (9:16) or the left two thirds (16:9), the faces split the rest; its sound plays
  and dips under the voices.
- **Put the clips in the Calendar:** `get_clips_to_post`, then `plan_clips` with a caption for every platform. Each clip goes to all connected accounts at
  free times ([details](CLIP_DELIVERY.md#from-finished-clips-to-every-connected-platform-companion-0890)). For everything else:
- Upload with `upload_local_asset`, link the outputs on the episode (`update_podcast_episode`), and put the approved finished files in
  the Media library and on the calendar (`create_schedule_draft`). New posts with publishing rights post
  automatically; pass `automaticPosting:false` when the host wants to review first.

## 4. Tell people

- Guest: the download page (long video, clips, captions) is emailed only after the host turns on delivery for that
  exact email (Send clips to guest in the room or the conversation). Once it is on, the server sends it by itself
  within about a minute of the clips being linked on the episode, and uploads tagged `metadata.recordingId` = the take
  are attached automatically 10 minutes after the last one. `queue_podcast_delivery` does the same on demand.
- Host: whoever turned delivery on gets their own copy of the same page by email ("Sent to <guest>: the clips").
  Also tell the host in the chat: what was made, where it is on the calendar, and what still waits for them.
