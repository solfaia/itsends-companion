'use strict';
// After the recording (17 Nov 2026): which saved takes still wait for their edit, and turning a LuxASR result into the
// word-timed transcript the clip tools read. Read-only towards itsends; files are only written inside the take's own
// clip-work folder. See docs/AFTER_RECORDING.md.
const fs = require('fs'), path = require('path');

const {afterRecordingQueue} = require('./after-recording-queue.cjs');

/** LuxASR JSON (one speaker track) → the word-timed transcript format of local-transcription.py. */
function luxasrToTranscript(doc, {speaker = '', language = 'lb'} = {}) {
  const raw = Array.isArray(doc) ? doc : doc?.segments || doc?.json?.segments || doc?.result?.segments || doc?.json || [];
  const segments = [];
  for (const s of Array.isArray(raw) ? raw : []) {
    const start = Number(s.start ?? s.begin ?? s.start_time), end = Number(s.end ?? s.stop ?? s.end_time), text = String(s.text ?? s.transcript ?? '').trim();
    if (!Number.isFinite(start) || !Number.isFinite(end) || end < start || !text) continue;
    let words = (s.words || []).map(w => ({word: String(w.word ?? w.text ?? '').trim(), start: Number(w.start ?? w.begin), end: Number(w.end ?? w.stop)})).filter(w => w.word && Number.isFinite(w.start) && Number.isFinite(w.end) && w.end >= w.start);
    let estimated = false;
    if (!words.length) {
      // No word times in the result: spread the words over the segment by length, and say so.
      const parts = text.split(/\s+/), total = parts.reduce((n, p) => n + p.length + 1, 0); let at = start; estimated = true;
      words = parts.map(p => { const d = (end - start) * (p.length + 1) / total, w = {word: p, start: +at.toFixed(3), end: +(at + d).toFixed(3)}; at += d; return w; });
    }
    if (estimated || end - start <= 30) { segments.push({start, end, text, words, ...(estimated ? {estimatedWordTimes: true} : {})}); continue; }
    // One long block per speaker (diarization off): cut it into sentences at . ! ? or a pause over 1.2 s.
    let run = [];
    const flush = () => { if (run.length) segments.push({start: run[0].start, end: run.at(-1).end, text: run.map(w => w.word).join(' '), words: run}); run = []; };
    words.forEach((w, i) => { if (run.length && w.start - run.at(-1).end > 1.2) flush(); run.push(w); if (/[.!?]$/.test(w.word) || i === words.length - 1) flush(); });
  }
  if (!segments.length) throw Error('No timed segments found in the LuxASR result.');
  const estimated = segments.some(s => s.estimatedWordTimes);
  return {engine: 'luxasr', language, speaker, filler_cutting_supported: false, wordTimestamps: true, ...(estimated ? {wordTimesEstimated: true} : {}), segments, text: segments.map(s => s.text).join(' ')};
}

/** Save a LuxASR result for one track as clip-work/<trackId>.transcript.json inside the take folder. */
function importTakeTranscript({directoryPath, trackId, file, language = 'lb'}) {
  const dir = fs.realpathSync(directoryPath);
  if (!/(?:^| · )recording_[a-zA-Z0-9-]+$/.test(path.basename(dir)) || !fs.existsSync(path.join(dir, 'session.json'))) throw Error('directoryPath must be a recording_UUID folder.');
  const m = JSON.parse(fs.readFileSync(path.join(dir, 'session.json'), 'utf8'));
  const track = (m.tracks || []).find(t => t.id === trackId && t.kind === 'audio'); if (!track) throw Error('Unknown audio track for this take: ' + trackId);
  if (fs.statSync(file).size > 40 * 1024 * 1024) throw Error('Transcript file too large.');
  const person = trackId === 'microphone' ? (m.participants || []).find(p => p.role === 'host') : (m.participants || []).find(p => p.id === track.participantId);
  const out = luxasrToTranscript(JSON.parse(fs.readFileSync(file, 'utf8')), {speaker: person?.id || trackId, language});
  const work = path.join(dir, 'clip-work'); fs.mkdirSync(work, {recursive: true, mode: 0o700}); if (fs.realpathSync(work) !== work) throw Error('Clip workspace must not be a symlink.');
  const target = path.join(work, trackId + '.transcript.json'); fs.writeFileSync(target + '.tmp', JSON.stringify(out, null, 2), {mode: 0o600}); fs.renameSync(target + '.tmp', target);
  return {saved: target, segments: out.segments.length, words: out.segments.reduce((n, s) => n + s.words.length, 0), wordTimesEstimated: !!out.wordTimesEstimated, next: 'Run prepare_recording_clips for this folder: it uses these transcripts instead of Whisper.'};
}

module.exports = {afterRecordingQueue, luxasrToTranscript, importTakeTranscript};
