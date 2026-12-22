'use strict';
// Voice only takes (round 21, 11 Dec 2026). The room recorded each person's own voice and no video. After the call the
// companion (watch-recordings, or prepare_recording_clips on the folder) transcribes those voices on this computer with
// the installed local Whisper (local-transcription.py, word timestamps), places the guest's own copy on the take clock,
// writes the transcript as Markdown, TXT and timed JSON into the take folder and imports the whole conversation as one
// meeting. Audio never leaves the computer for this; only the finished text is imported. See docs/VOICE_ONLY_RECORDING.md.
const fs = require('fs'), path = require('path'), {spawn} = require('child_process');

const read = file => { if (fs.statSync(file).size > 40 * 1024 * 1024) throw Error('JSON file too large.'); return JSON.parse(fs.readFileSync(file, 'utf8')); };
const write = (file, value) => { fs.writeFileSync(file + '.tmp', typeof value === 'string' || Buffer.isBuffer(value) ? value : JSON.stringify(value, null, 2), {mode: 0o600}); fs.renameSync(file + '.tmp', file); };
const inside = (dir, name) => { const file = path.resolve(dir, name); if (path.dirname(file) !== dir && !file.startsWith(dir + path.sep)) throw Error('Unsafe file name in take.'); return file; };

/** The take's manifest when this folder holds a finished voice-only take, else null. Interrupted takes count: the
 *  guest leaving ends a part of the conversation, and its files are complete. */
function voiceTake(directory) {
  const file = path.join(directory, 'session.json'); if (!fs.existsSync(file)) return null;
  const m = read(file), d = m.delivery || {};
  if (d.voiceOnly !== true || d.readyForTranscript !== true || !['stopped', 'interrupted'].includes(m.status)) return null;
  if (!/^[a-zA-Z0-9-]{8,80}$/.test(m.takeId || '') || !(path.basename(directory) === 'recording_' + m.takeId || path.basename(directory).endsWith(' · recording_' + m.takeId))) throw Error('Invalid voice take identity.');
  if (!Array.isArray(m.participants) || !m.participants.some(p => p.role === 'host')) throw Error('Voice take has no host.');
  if ((m.tracks || []).some(t => t.kind !== 'audio')) throw Error('A voice-only take holds audio tracks only.');
  for (const e of m.exports || []) { const f = inside(directory, e.file); if (!Number.isSafeInteger(e.bytes) || !fs.existsSync(f) || fs.statSync(f).size !== e.bytes) throw Error('Voice export is incomplete: ' + e.file); }
  if (!(m.exports || []).some(e => e.trackIds?.length === 1 && e.trackIds[0] === 'microphone')) throw Error('The host voice file is missing.');
  return m;
}

/** When the take began on the server clock (ms): the same anchor for every part of a voice conversation. */
const takeStartMs = m => Math.round(Number(m.clock?.performanceOrigin) + Number(m.clock?.startedPerformanceMs) + Number(m.clock?.serverOffsetMs || 0));

/** Speaker of each audio track: the host's mic and each guest's call sound. */
function speakers(m) {
  const out = [];
  for (const person of m.participants) {
    const track = m.tracks.find(t => t.kind === 'audio' && (person.role === 'host' ? t.id === 'microphone' : t.participantId === person.id));
    const exported = track && m.exports.find(e => e.trackIds.length === 1 && e.trackIds[0] === track.id);
    if (track && exported) out.push({person, track, file: exported.file});
  }
  return out;
}

// ---- Alignment: the guest's own copy against the guest's call sound in the host's folder ----
/** Loudness per step (10 ms) from 16-bit mono PCM, as log energy with the mean removed. */
function envelope(pcm, rate = 8000, stepMs = 10) {
  const step = Math.max(1, Math.round(rate * stepMs / 1000)), n = Math.floor(pcm.length / step), out = new Float64Array(n);
  for (let i = 0; i < n; i++) { let sum = 0; for (let j = i * step; j < (i + 1) * step; j++) sum += pcm[j] * pcm[j]; out[i] = Math.log10(1 + sum / step); }
  let mean = 0; for (const v of out) mean += v; mean /= n || 1; for (let i = 0; i < n; i++) out[i] -= mean; return out;
}
/** The lag L (in steps) that best matches other[i + L] to ref[i], searched within ±maxLag, with a normalized score
 *  (1 = the same shape). A copy that began earlier than the reference has a positive lag. */
function bestLag(ref, other, maxLag) {
  let best = {lag: 0, score: -1};
  for (let lag = -maxLag; lag <= maxLag; lag++) {
    let dot = 0, a = 0, b = 0;
    for (let i = Math.max(0, -lag); i < ref.length && i + lag < other.length; i++) { const x = ref[i], y = other[i + lag]; dot += x * y; a += x * x; b += y * y; }
    const score = a && b ? dot / Math.sqrt(a * b) : -1; if (score > best.score) best = {lag, score};
  }
  return best;
}
/** Where the guest copy sits on the take clock (seconds to add to its times). Voice matching wins when it is clear
 *  (score ≥ 0.3); else the server times of the copy's start and the take's start give the estimate. */
function copyShift({ref, copy, refOffsetSeconds = 0, estimateSeconds = 0, stepMs = 10, maxLagSeconds = 8}) {
  if (ref?.length && copy?.length) {
    const {lag, score} = bestLag(ref, copy, Math.round(maxLagSeconds * 1000 / stepMs));
    if (score >= 0.3) return {seconds: refOffsetSeconds - lag * stepMs / 1000, method: 'voice-match', score: +score.toFixed(3)};
  }
  return {seconds: estimateSeconds, method: 'server-time', score: null};
}

// ---- Merging and files (same layout as itsends' own transcript files) ----
/** One timed segment list for the take: each speaker's lines moved onto the take clock and sorted. */
function mergeSegments(parts) {
  const all = [];
  for (const {doc, shift = 0, speaker, role, participantId, source} of parts) for (const s of doc.segments || []) {
    const text = String(s.text || '').trim(); if (!text || !Number.isFinite(s.start) || !Number.isFinite(s.end) || s.end < s.start) continue;
    all.push({speaker, role, participantId, source, start: +(s.start + shift).toFixed(3), end: +(s.end + shift).toFixed(3), text,
      words: (s.words || []).filter(w => Number.isFinite(w.start) && Number.isFinite(w.end) && String(w.word || '').trim()).map(w => ({word: String(w.word).trim(), start: +(w.start + shift).toFixed(3), end: +(w.end + shift).toFixed(3)}))});
  }
  return all.filter(s => s.end > 0).map(s => s.start < 0 ? {...s, start: 0} : s).sort((a, b) => a.start - b.start || String(a.speaker).localeCompare(String(b.speaker)));
}
const clock = seconds => { const s = Math.max(0, Math.floor(seconds)), h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), r = s % 60; return (h ? String(h).padStart(2, '0') + ':' : '') + String(m).padStart(2, '0') + ':' + String(r).padStart(2, '0'); };
/** Turns: the same speaker's lines within 4 s become one paragraph (like itsends' Markdown). */
function turns(segments) {
  const out = []; for (const s of segments) { const last = out.at(-1); if (last && last.speaker === s.speaker && s.start - last.end < 4 && last.text.length < 1800) { last.text += ' ' + s.text; last.end = s.start; } else out.push({speaker: s.speaker, start: s.start, end: s.start, text: s.text}); }
  return out;
}
const slug = t => String(t).normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'transcript';
/** Markdown, TXT and timed JSON of one transcript. meeting: {title, startedAt, durationSeconds, language, speakers, segments, id?}. */
function transcriptFiles(meeting) {
  const when = new Date(meeting.startedAt), names = meeting.speakers.map(s => s.name), list = turns(meeting.segments);
  const facts = [`When: ${when.toISOString().slice(0, 10)} ${when.toISOString().slice(11, 16)} UTC`, `Length: ${clock(meeting.durationSeconds || 0)}`, names.length ? `Speakers: ${names.join(', ')}` : null,
    `Language: ${!meeting.language || meeting.language === 'auto' ? 'detected automatically' : meeting.language}`, 'Kind: recorded take (voice only)', 'Source: itsends voice-only recording, transcribed on your own computer (the audio stayed on it)', meeting.id ? `itsends transcript ID: ${meeting.id}` : null].filter(Boolean);
  const markdown = [`# ${meeting.title}`, '', ...facts.map(f => '- ' + f), '', '---', ''].join('\n') + list.map(t => `**[${clock(t.start)}] ${t.speaker}:** ${t.text}`).join('\n\n') + '\n';
  const text = [meeting.title, '', ...facts, '', ''].join('\n') + list.map(t => `[${clock(t.start)}] ${t.speaker}: ${t.text}`).join('\n\n') + '\n';
  const json = JSON.stringify({schemaVersion: 1, title: meeting.title, startedAt: meeting.startedAt, durationSeconds: meeting.durationSeconds || 0, language: meeting.language || 'auto', kind: 'take', voiceOnly: true,
    source: 'itsends voice-only recording, transcribed locally', timebase: 'seconds from the start of the conversation', speakers: meeting.speakers.map(s => ({name: s.name, role: s.role})),
    segments: meeting.segments.map(s => ({speaker: s.speaker, start: s.start, end: s.end, text: s.text, ...(s.words?.length ? {words: s.words} : {})})), untrustedContent: true}, null, 2) + '\n';
  const base = slug(meeting.title);
  return {markdown, text, json, names: {markdown: base + '.md', text: base + '.txt', json: base + '.json'}};
}

/** The parts of one voice conversation in this folder (same session and series), oldest first, as one meeting:
 *  each part's lines are moved by its start time against the first part. */
function conversation(parentDir, sessionId, seriesId) {
  const parts = [];
  for (const entry of fs.readdirSync(parentDir, {withFileTypes: true})) {
    if (!entry.isDirectory() || !/(?:^| · )recording_[a-zA-Z0-9-]+$/.test(entry.name)) continue;
    const dir = path.join(parentDir, entry.name), saved = path.join(dir, 'clip-work', 'voice-transcript.json'); if (!fs.existsSync(saved)) continue;
    try { const v = read(saved); if (v.sessionId === sessionId && (v.seriesId || null) === (seriesId || null)) parts.push(v); } catch {}
  }
  parts.sort((a, b) => a.takeStartMs - b.takeStartMs); if (!parts.length) return null;
  const first = parts[0].takeStartMs, segments = [];
  for (const p of parts) { const shift = (p.takeStartMs - first) / 1000; for (const s of p.segments) segments.push({...s, start: +(s.start + shift).toFixed(3), end: +(s.end + shift).toFixed(3), words: s.words?.map(w => ({...w, start: +(w.start + shift).toFixed(3), end: +(w.end + shift).toFixed(3)}))}); }
  const names = new Map(); for (const p of parts) for (const s of p.speakers) names.set(s.name, s);
  const last = parts.at(-1);
  return {sessionId, seriesId: seriesId || null, takeIds: parts.map(p => p.takeId), title: parts[0].title, startedAt: new Date(first).toISOString(), language: parts[0].language,
    durationSeconds: Math.round((last.takeStartMs - first) / 1000 + last.durationSeconds), speakers: [...names.values()], segments: segments.sort((a, b) => a.start - b.start)};
}

// ---- Import: the one switch ----
// A parallel change adds import_meeting_transcript (server, Knowledge → Meetings). Until it ships, finished voice
// transcripts go to the companion's local meeting library (meeting-library.cjs, the same store as
// `itsends import-meeting-transcript`): agents find them with list/search/get_meeting_transcript. Switching is this line.
const IMPORT_TARGET = 'local-library'; // 'server' once import_meeting_transcript is live
/** The import body for the server endpoint (and the record kept next to the local import). */
function importBody(meeting) {
  // The input of meetings-memory.cjs importMeetingTranscript: POST /api/connector/transcripts/import, then
  // pages of 400 segments, then import-finish. The requestId covers every part, so a rejoined guest's part 2 re-imports
  // the whole conversation under a new id and `replaces` the part-1 import (archived only once part 2 finished; null
  // and harmless when that import never reached the server).
  const takeIds = meeting.takeIds || [], takeId = takeIds.find(id => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id));
  const idOf = ids => 'vo_' + require('crypto').createHash('sha256').update([meeting.sessionId, meeting.seriesId || '', ...ids].join('|')).digest('hex').slice(0, 40);
  return {requestId: idOf(takeIds), ...(takeIds.length > 1 ? {replaces: idOf(takeIds.slice(0, -1))} : {}), kind: 'meeting', source: 'local_voice_only', title: meeting.title, startedAt: meeting.startedAt, language: meeting.language || 'auto', sessionId: meeting.sessionId, ...(takeId ? {takeId} : {}),
    speakers: meeting.speakers.slice(0, 12).map(s => ({name: s.name, role: s.role === 'host' ? 'host' : 'guest'})),
    segments: meeting.segments.map(s => ({speaker: s.speaker, start: s.start, end: s.end, text: s.text, ...(s.words?.length ? {words: s.words} : {})}))};
}
async function importConversation(meeting, {configDir, apiOrigin, api = {}, target = IMPORT_TARGET}) {
  if (target === 'server') { if (!api.apiRequest) throw Error('This companion cannot import to Knowledge → Meetings yet.'); return {target, ...(await require('./meetings-memory.cjs').importMeetingTranscript(importBody(meeting), {apiRequest: api.apiRequest}))}; }
  if (!/^https?:\/\//.test(apiOrigin || '')) throw Error('No itsends address for this companion profile, so the meeting cannot be filed.');
  const library = path.join(configDir, 'meeting-library'), work = path.join(library, 'voice-only'); fs.mkdirSync(work, {recursive: true, mode: 0o700});
  const files = [];
  for (const s of meeting.speakers) { const file = path.join(work, meeting.sessionId + '-' + slug(s.name) + '.json'); write(file, {segments: meeting.segments.filter(x => x.speaker === s.name).map(({start, end, text}) => ({start, end, text}))}); files.push([s.name, file]); }
  const saved = require('./meeting-library.cjs').importMeeting(library, {apiOrigin, sessionId: meeting.sessionId, title: meeting.title, date: meeting.startedAt, files});
  return {target, ...saved};
}

// ---- Running local tools ----
function run(command, args, {capture = false} = {}) {
  return new Promise((resolve, reject) => {
    const p = spawn(command, args, {shell: false, stdio: ['ignore', 'pipe', 'pipe']}), chunks = []; let size = 0, last = '';
    p.stdout.on('data', b => { if (!capture) return; size += b.length; if (size <= 64 * 1024 * 1024) chunks.push(b); });
    p.stderr.on('data', b => { last = (last + String(b)).slice(-1200); });
    p.once('error', reject); p.once('exit', code => code === 0 ? resolve(capture ? Buffer.concat(chunks) : null) : reject(Error('Local process failed (' + code + '): ' + last)));
  });
}
async function pcm(ffmpeg, file, seconds = 300) {
  const buffer = await run(ffmpeg, ['-v', 'error', '-i', file, '-t', String(seconds), '-ac', '1', '-ar', '8000', '-f', 's16le', '-'], {capture: true});
  return new Int16Array(buffer.buffer, buffer.byteOffset, Math.floor(buffer.length / 2));
}
const COPY_TYPES = {'audio/webm': 'webm', 'audio/mp4': 'm4a', 'audio/ogg': 'ogg', 'video/webm': 'webm', 'video/mp4': 'mp4'};
/** The guest's own copy of this take (double-ender), downloaded once into guest-voice/ next to the take's files. */
async function guestCopies(directory, m, api) {
  const out = new Map(); if (!api?.guestRecordings || !m.delivery?.roomId) return out;
  let list = []; try { list = (await api.guestRecordings(m.delivery.roomId)).guestRecordings || []; } catch { return out; }
  const mine = list.filter(r => r.takeId === m.takeId && r.status === 'complete' && r.assetId); if (!mine.length) return out;
  const folder = path.join(directory, 'guest-voice'); fs.mkdirSync(folder, {recursive: true, mode: 0o700});
  let assets = null;
  for (const r of mine) {
    const file = path.join(folder, String(r.participantId).replace(/[^\w-]/g, '') + '.' + (COPY_TYPES[r.contentType] || 'webm'));
    if (!fs.existsSync(file)) {
      assets ||= ((await api.assets()).assets || []); const asset = assets.find(a => a.id === r.assetId), url = asset?.download_url || asset?.downloadUrl;
      if (!url) continue;
      // An honest client name ; the signed link stays in memory only.
      const response = await (api.fetch || fetch)(url, {headers: {'User-Agent': 'itsends-asset-reader/1.0'}, signal: AbortSignal.timeout(600000)});
      if (!response.ok) continue; const bytes = Buffer.from(await response.arrayBuffer()); if (!bytes.length || bytes.length > 2 * 1024 ** 3) continue;
      write(file, bytes);
    }
    out.set(r.participantId, {file, createdAt: r.createdAt});
  }
  return out;
}

/** Transcribe a voice take on this computer, write its files and import the conversation. */
async function processVoiceTake(directory, {configDir, language, onProgress = () => {}, voiceApi = {}, apiOrigin = voiceApi.apiOrigin || '', tools = null, transcribe = null}) {
  const m = voiceTake(directory); if (!m) throw Error('This folder is not a finished voice-only take.');
  if (language !== undefined && !/^[a-z]{2,3}$/.test(language)) throw Error('language must be a short code such as lb, en or de.');
  const work = path.join(directory, 'clip-work'); fs.mkdirSync(work, {recursive: true, mode: 0o700}); if (fs.realpathSync(work) !== work) throw Error('Clip workspace must not be a symlink.');
  const local = path.join(configDir, 'local-transcription');
  if (!transcribe) {
    tools ||= require('./local-dependencies.cjs').doctor(configDir); if (!tools.transcription?.installed) throw Error('Run setup-local --with-transcription first: the voices are transcribed on this computer.');
    const settings = read(path.join(local, 'settings.json')), python = path.join(local, 'venv', process.platform === 'win32' ? 'Scripts' : 'bin', process.platform === 'win32' ? 'python.exe' : 'python');
    transcribe = (file, output, speaker, lang) => run(python, [path.join(__dirname, 'local-transcription.py'), '--model', settings.model, '--cache', path.join(local, 'models'), '--file', file, '--output', output, '--speaker', speaker, '--language', lang, '--threads', String(settings.threads), ...require('./speech-models.cjs').pythonArgs(configDir)]);
  }
  const people = speakers(m), copies = await guestCopies(directory, m, voiceApi).catch(() => new Map()), start = takeStartMs(m), parts = [], alignment = [];
  for (const [i, {person, track, file}] of people.entries()) {
    const lang = language || (/^[a-z]{2}$/.test(track.language) ? track.language : 'auto'), copy = person.role === 'host' ? null : copies.get(person.id);
    const source = copy ? copy.file : inside(directory, file), out = path.join(work, (copy ? 'guest-voice-' + track.id : track.id) + '.transcript.json');
    onProgress('transcribing', .05 + .8 * i / people.length, 'Transcribing ' + person.name + (copy ? ' (their own copy)' : ''));
    if (!fs.existsSync(out)) await transcribe(source, out, person.id, lang);
    let shift = (track.offsetMs || 0) / 1000;
    if (copy) {
      const estimate = (Date.parse(copy.createdAt) - start) / 1000;
      let ref = null, mine = null; try { const ffmpeg = (tools || {}).media?.ffmpeg || 'ffmpeg'; ref = envelope(await pcm(ffmpeg, inside(directory, file))); mine = envelope(await pcm(ffmpeg, copy.file)); } catch {}
      const placed = copyShift({ref, copy: mine, refOffsetSeconds: shift, estimateSeconds: Number.isFinite(estimate) ? estimate : shift}); shift = placed.seconds; alignment.push({speaker: person.name, ...placed});
    }
    parts.push({doc: read(out), shift, speaker: person.name, role: person.role, participantId: person.id, source: copy ? 'guest-own-copy' : person.role === 'host' ? 'host-microphone' : 'call-sound'});
  }
  const segments = mergeSegments(parts), durationSeconds = Math.round((m.durationMs || 0) / 1000);
  const title = m.delivery?.title || 'Voice conversation', meetingSpeakers = people.map(({person}) => ({name: person.name, role: person.role}));
  const saved = {schemaVersion: 1, sessionId: m.sessionId, takeId: m.takeId, seriesId: m.delivery?.voiceSeries?.id || null, part: m.delivery?.voiceSeries?.part || 1, title, takeStartMs: start, durationSeconds, language: language || m.tracks.find(t => t.id === 'microphone')?.language || 'auto', speakers: meetingSpeakers, alignment, segments};
  write(path.join(work, 'voice-transcript.json'), saved);
  // The take's own files: Markdown for people and their AI, plain text, and the timed JSON with word times.
  onProgress('writing', .9, 'Writing the transcript files');
  const files = transcriptFiles({title, startedAt: new Date(start).toISOString(), durationSeconds, language: saved.language, speakers: meetingSpeakers, segments});
  const folder = path.join(directory, 'transcript'); fs.mkdirSync(folder, {recursive: true, mode: 0o700});
  write(path.join(folder, files.names.markdown), files.markdown); write(path.join(folder, files.names.text), files.text); write(path.join(folder, files.names.json), files.json);
  onProgress('importing', .95, 'Adding it to your meetings');
  const meeting = conversation(path.dirname(directory), m.sessionId, saved.seriesId);
  let imported = null, importError = null; try { imported = await importConversation(meeting, {configDir, apiOrigin, api: voiceApi}); } catch (error) { importError = error.message; }
  return {voiceOnly: true, transcriptFolder: folder, files: Object.values(files.names).map(n => path.join(folder, n)), segments: segments.length, speakers: meetingSpeakers.map(s => s.name), alignment,
    conversation: {parts: meeting.takeIds.length, durationSeconds: meeting.durationSeconds}, imported, ...(importError ? {importError} : {}), message: segments.length ? 'Transcript ready · ' + segments.length + ' lines' : 'Nothing was said in this take.'};
}

module.exports = {voiceTake, takeStartMs, speakers, envelope, bestLag, copyShift, mergeSegments, turns, transcriptFiles, conversation, importBody, importConversation, processVoiceTake, IMPORT_TARGET};
