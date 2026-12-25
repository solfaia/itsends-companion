# Voice only recording (round 21)

The host can record voice without video. The host's microphone and the received call tracks stay on the
computer. Each guest's clean microphone track can upload to the host's private cloud storage during the
call. The companion downloads that copy when available. It transcribes locally and files the result with
speaker names and times. A separate live transcription session may still send audio chunks for processing.

## Guest original retention

13 December 2026 · Codex. The isolated test uses the same [verified save and keep choices](AFTER_RECORDING.md#protect-the-originals)
for guest audio and video. The automatic `guest-voice/` transcription cache and the host's recording of call
sound do not trigger cloud removal. Only an authorized owner companion can acknowledge a durable local
save after explaining the 30-day choice. Save under `guest-originals/`, show the exact deadline and offer
**Keep in itsends**. The host can keep the file until its deletion starts. A guest copy from before
verification remains outside this process. Leave all local originals intact.

The recording mode comes from the authenticated room's recording proof. A voice-only session validates
one microphone track and one audio track per admitted guest, including camera-off devices. A missing track
or wrong participant fails registration. Keep the files on disk while recovering a failed registration.

## The flow

1. **Record options.** When a guest is in the room (and the browser can record), a small chevron key appears next to Record. It opens a code-drawn sheet with two 3D cards:
   - **Video and voice:** "Everything, for clips and the long video." This is the full round 19 recording.
   - **Voice only** records each microphone separately. Local transcription uses the host’s computer. Each guest’s original audio uploads privately to the workspace.
   - The choice is remembered per browser (`localStorage` key `itsends-record-mode`, default `full`). Solo studios keep their single Record key.
   - The key and sheet stay hidden until they are useful (progressive disclosure). With the camera off and everything else ready, Record opens the sheet on Voice only instead of staying grey.
2. **Record voice.** The Record key reads "Record voice" (teal). The host's recorder writes `microphone.webm` plus one file per guest's call sound (`guest_audio.webm`, `guest_<id>_audio.webm`), using the same round 19 recorder and track ids, so every tool reads them the same way. No camera, screen or watch-together tracks are recorded, and Record never asks to share a tab.
3. **The guest's own copy.** The room tells the guest browser `recordingVoiceOnly: true`. The double-ender then records their mic only (`audio/webm;codecs=opus` at 128 kbit/s, falling back to `audio/webm` or `audio/mp4`) and uploads it as before. The finished asset has kind `audio`, title "Name · own voice" and `metadata.voiceOnly: true`.
4. **Saving.** `session.json` carries `recordMode: "voice"` and `delivery: {voiceOnly: true, localTranscription: true, roomId, voiceSeries: {id, part}, readyForClips: false, readyForTranscript: true}`.
5. **Local transcription.** `watch-recordings` (and `prepare_recording_clips` on the folder) recognises voice takes and runs `processVoiceTake` instead of clip cutting (see below).
6. **Sharing.** The take's transcripts appear on the guest delivery page as three files.

## Edge cases

| Situation | What happens |
|---|---|
| **Transcribe already on, then Voice only** | Both keep working. A voice take never starts the cloud take transcript; a meeting transcript started with Transcribe carries on, and the sheet says so ("Transcribe stays on: the cloud transcript keeps going too."). |
| **Switching voice → full (or back) during a take** | A branded confirm ("Save this voice take and start recording video and voice?") saves the current take, then starts the new mode. Both takes stay in the folder. Switching to full with the camera off saves and says "Turn on your camera, then press Record." Between takes the choice is simply set. |
| **Mute** | During a take the mic stays held and records silence, as in every take. The transcript simply has no lines there. |
| **A guest's line drops** | The take goes on, silent where they were away, and they come back into it by themselves (INTERVIEW_ROOM.md). Until 25 Dec 2026 ten seconds without media saved the take, like a leave. |
| **The guest loads the page again** | They press Join and are back in the running take. Their own copy would miss a part, and the transcript is written from the copy alone. So none is begun in the middle of a take (`voice_copy_would_be_partial`), and one that ended before its take is listed as `partial`, never as `complete`. The companion then uses the call's sound, which has all of it. |
| **The guest leaves and rejoins** | When nobody the take records is left, the room ends it (a dropped line counts as leaving after two minutes). A voice take is saved as interrupted but complete (`readyForTranscript: true`), and the conversation waits. When the guest is back and their sound is live (within 30 minutes, up to 20 parts), the recorder quietly starts part 2 of the same series, with no dialog and no countdown error. The companion merges the parts into one meeting, each placed after the previous by its start time. |
| **The host presses Stop** | Ends the series. The next Record starts a new conversation. |
| **The ending** | Each side keeps its own audio: the host's folder has the host mic and the guest's call sound, and the guest's clean copy is uploaded to the workspace. The companion writes the transcript next to them. |
| **No mic** | Record voice is unavailable ("Turn on your mic to record voice only."). |
