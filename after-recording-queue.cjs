'use strict';
// Which saved takes still wait for their edit (docs/AFTER_RECORDING.md). Its own file so the server can use it too.

/** Registered takes from the last `days` days whose episode is not ready yet, newest first. */
function afterRecordingQueue(recordings, episodes, {now = Date.now(), days = 14} = {}) {
  const bySession = new Map((episodes || []).filter(e => e.sessionId).map(e => [e.sessionId, e]));
  return (recordings || []).filter(r => r.manifest && r.manifest.status === 'stopped' && now - Date.parse(r.updated_at) < days * 864e5).map(r => {
    const m = r.manifest, ep = bySession.get(r.id);
    if (ep?.readiness?.ready === true) return null;
    const language = ep?.language || null, lb = language === 'lb';
    // Round 21: a Voice only take (audio tracks only) is transcribed by the companion on this computer; no clips.
    const voice = (m.tracks || []).length > 0 && m.tracks.every(t => t.kind === 'audio');
    if (voice) return {sessionId: r.id, title: r.title, mode: r.mode, voiceOnly: true, savedAt: r.updated_at, durationMinutes: Math.round((m.durationMs || 0) / 60000), folder: (m.folderName || '?') + '/' + (m.directoryName || ''), exports: (m.exports || []).map(e => e.file), episodeId: ep?.id || null, language, guests: ep?.guests || [], missing: ep?.readiness?.missing || ['episode'],
      next: [lb ? 'Transcribe each voice with LuxASR (host runs it), then import_take_transcript; or let the companion transcribe it with local Whisper' : 'The running companion (watch-recordings) transcribes the voices on this computer; or run prepare_recording_clips on the folder (voice-only takes give a transcript, no clips)', 'Read it with list_meeting_transcripts / get_meeting_transcript, or the files in the take folder (transcript/: .md, .txt, .json)', 'Tell the host the transcript is ready; there is no video to edit']};
    return {
      sessionId: r.id, title: r.title, mode: r.mode, savedAt: r.updated_at, durationMinutes: Math.round((m.durationMs || 0) / 60000),
      folder: (m.folderName || '?') + '/' + (m.directoryName || ''), exports: (m.exports || []).map(e => e.file),
      episodeId: ep?.id || null, language, guests: ep?.guests || [], missing: ep?.readiness?.missing || ['episode'],
      next: [lb ? 'Transcribe each speaker track with LuxASR (host runs it; see guide after-recording), then import_take_transcript' : 'prepare_recording_clips with language ' + (language || 'of the conversation'),
        'Clips: get_clips_to_post, write each one a caption per platform, then plan_clips puts them in the Calendar on every connected account', 'Edit the long video for YouTube; upload_local_asset, link outputs on the episode, schedule on the calendar', 'Tell the host; guest delivery only after the host turns it on']
    };
  }).filter(Boolean).sort((a, b) => String(b.savedAt).localeCompare(String(a.savedAt)));
}

module.exports={afterRecordingQueue};
