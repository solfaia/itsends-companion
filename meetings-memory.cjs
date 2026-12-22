'use strict';
// Meetings memory tools (11 Dec 2026): import_meeting_transcript and save_meeting_summary. The import reads word-timed
// JSON the companion already writes (local-transcription.py: segments with start/end, text, words; speaker per file or
// per segment) or a LuxASR result, through the same normalizer as import_take_transcript, and stores it in
// Knowledge → Meetings. Files are read locally and only the text, speakers and times are sent to the person's own
// itsends workspace. See docs/MEETINGS_MEMORY.md.
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const {luxasrToTranscript} = require('./after-recording.cjs');

const PAGE = 400, MAX_SEGMENTS = 20000, MAX_FILE = 40 * 1024 * 1024;

// One parsed document (+ optional speaker name) → segments [{speaker,start,end,text,words:[[w,a,b]]}].
function segmentsOf(doc, {speaker, language}) {
  // LuxASR's own result is {json: [segments], srt, text}; its segments can be one long block per speaker, which
  // luxasrToTranscript cuts into sentences.
  const raw = Array.isArray(doc) ? doc : doc?.segments || doc?.json?.segments || doc?.result?.segments || (Array.isArray(doc?.json) ? doc.json : []);
  const name = s => String(speaker || s || doc?.speaker || 'Speaker').trim().slice(0, 80) || 'Speaker';
  // A file that names the speaker per segment (diarized or merged) keeps those names unless one was given.
  const groups = new Map();
  for (const s of Array.isArray(raw) ? raw : []) { const who = name(speaker ? null : s?.speaker || s?.words?.[0]?.speaker); if (!groups.has(who)) groups.set(who, []); groups.get(who).push(s); }
  const out = [];
  for (const [who, list] of groups) {
    let normalized; try { normalized = luxasrToTranscript({segments: list}, {speaker: who, language: language || doc?.language || 'auto'}); } catch { continue; }
    for (const s of normalized.segments) out.push({speaker: who, start: s.start, end: s.end, text: s.text, ...(s.estimatedWordTimes ? {} : {words: s.words.map(w => [w.word, w.start, w.end])})});
  }
  return out;
}

function readImport(input) {
  const files = input.files || (input.file ? [{file: input.file, speaker: input.speaker}] : []);
  if (!files.length && !Array.isArray(input.segments)) throw Error('Give file (one transcript JSON), files [{file, speaker}] or segments.');
  if (files.length > 12) throw Error('At most 12 files (one per speaker).');
  const segments = [], hash = crypto.createHash('sha256'); let language = input.language || null;
  for (const f of files) {
    const file = path.resolve(String(f.file || ''));
    if (!/\.json$/i.test(file)) throw Error('Transcript files must be .json: ' + path.basename(file));
    const stat = fs.statSync(file); if (!stat.isFile() || stat.size > MAX_FILE) throw Error('Transcript file missing or larger than 40 MB: ' + path.basename(file));
    const text = fs.readFileSync(file, 'utf8'); hash.update(text); const doc = JSON.parse(text);
    if (!language && typeof doc.language === 'string' && /^[a-z]{2,3}$/.test(doc.language)) language = doc.language;
    segments.push(...segmentsOf(doc, {speaker: f.speaker, language}));
  }
  if (Array.isArray(input.segments)) { hash.update(JSON.stringify(input.segments)); segments.push(...segmentsOf({segments: input.segments}, {speaker: input.speaker, language})); }
  segments.sort((a, b) => a.start - b.start || String(a.speaker).localeCompare(String(b.speaker)));
  if (!segments.length) throw Error('No timed segments with text were found.');
  if (segments.length > MAX_SEGMENTS) throw Error('Transcript has more than 20,000 segments; split it into several meetings.');
  hash.update(String(input.title || '') + '|' + String(input.startedAt || ''));
  return {segments, language, digest: hash.digest('hex').slice(0, 32)};
}

async function importMeetingTranscript(input, {apiRequest}) {
  const {segments, language, digest} = readImport(input);
  const requestId = input.requestId || 'imp_' + digest;
  const started = await apiRequest('POST', '/api/connector/transcripts/import', {requestId, ...(input.title ? {title: input.title} : {}), ...(input.kind ? {kind: input.kind} : {}), ...(input.startedAt ? {startedAt: input.startedAt} : {}), language: language || 'auto', source: input.source || 'companion', ...(input.sessionId ? {sessionId: input.sessionId} : {}), ...(input.takeId ? {takeId: input.takeId} : {}), ...(Array.isArray(input.speakers) && input.speakers.length ? {speakers: input.speakers.slice(0, 12).map(s => ({name: String(s && s.name || '').slice(0, 80), ...(s && ['host', 'guest'].includes(s.role) ? {role: s.role} : {})}))} : {})});
  const id = started.transcript.id;
  if (started.transcript.status === 'done') return {transcript: started.transcript, alreadyImported: true, next: 'This transcript was imported before. Search it with search_meeting_transcripts.'};
  let pages = 0;
  for (let i = 0; i < segments.length; i += PAGE) { await apiRequest('POST', `/api/connector/transcripts/${id}/segments`, {page: i / PAGE, segments: segments.slice(i, i + PAGE)}); pages++; }
  const done = await apiRequest('POST', `/api/connector/transcripts/${id}/import-finish`, input.replaces ? {replaces: String(input.replaces)} : {});
  return {...done, imported: {segments: segments.length, pages, speakers: [...new Set(segments.map(s => s.speaker))], language: language || 'auto', wordTimes: segments.some(s => s.words?.length)}};
}

module.exports = {importMeetingTranscript, readImport, segmentsOf};
