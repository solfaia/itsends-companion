"""Word timing step (the same idea as itsends clipping: measured word-timed JSON first, then captions and edits).

Runs the itsends local faster-whisper model on each recorded line of narration.wav, then aligns the measured words
to the script words (the script spelling wins; whisper only supplies timing). Script words whisper did not hear get
times interpolated from their neighbours, so every script word has a start and an end.

  ~/.solfaia-content-machine/local-transcription/venv/bin/python src/words.py build/<build>
  -> build/<build>/words.json  [{id, speaker, start, end, words: [{w, start, end}]}]   (seconds in the film)

Everything else reads words.json: dynamic captions (captions.py), word anchors for feature keyframes (beats.py),
lip sync (castfilm.py).
"""
import sys, json, re, wave, difflib, os
os.environ['ORT_DISABLE_TELEMETRY'] = os.environ['HF_HUB_DISABLE_TELEMETRY'] = '1'  # before any speech library loads: no usage data to Microsoft or Hugging Face
from pathlib import Path
import numpy as np

MODEL_DIR = Path(os.environ.get('ITSENDS_WHISPER_CACHE',str(Path.home()/'.solfaia-content-machine/local-transcription/models')))


def norm(w): return re.sub(r'[^a-z0-9]', '', w.lower())


def load_wav(path):
    with wave.open(str(path)) as f:
        sr, ch = f.getframerate(), f.getnchannels()
        x = np.frombuffer(f.readframes(f.getnframes()), np.int16).astype(np.float32) / 32768
    if ch > 1: x = x.reshape(-1, ch).mean(1)
    if sr != 16000:                                   # linear resample is plenty for word timing
        n = int(len(x) * 16000 / sr)
        x = np.interp(np.linspace(0, len(x) - 1, n), np.arange(len(x)), x).astype(np.float32)
    return x


def align(script, heard, t0, t1):
    """script: list of words; heard: [(word, start, end)]. -> [(word, start, end)] for every script word."""
    a = [norm(w) for w in script]; b = [norm(h[0]) for h in heard]
    out = [None] * len(script)
    for op, i1, i2, j1, j2 in difflib.SequenceMatcher(None, a, b, autojunk=False).get_opcodes():
        if op == 'equal':
            for k in range(i2 - i1): out[i1 + k] = (heard[j1 + k][1], heard[j1 + k][2])
        elif op == 'replace':                          # e.g. "thirty-three" heard as "33": share the heard span by length
            s, e = heard[j1][1], heard[j2 - 1][2]
            lens = [max(1, len(a[i])) for i in range(i1, i2)]; tot = sum(lens); acc = 0
            for k, i in enumerate(range(i1, i2)):
                out[i] = (s + (e - s) * acc / tot, s + (e - s) * (acc + lens[k]) / tot); acc += lens[k]
    # interpolate words whisper missed
    i = 0
    while i < len(out):
        if out[i] is None:
            j = i
            while j < len(out) and out[j] is None: j += 1
            s = out[i - 1][1] if i > 0 else t0
            e = out[j][0] if j < len(out) else t1
            lens = [max(1, len(a[k])) for k in range(i, j)]; tot = sum(lens); acc = 0
            for k in range(i, j):
                out[k] = (s + (e - s) * acc / tot, s + (e - s) * (acc + lens[k - i]) / tot); acc += lens[k - i]
            i = j
        else: i += 1
    return [(w, round(s, 3), round(max(e, s + .05), 3)) for w, (s, e) in zip(script, out)]


def degenerate(al):
    """True when an alignment is unusable: words running backwards, or most words squeezed under 75 ms
    (whisper sometimes collapses a whole sentence into a few frames; mouths and cuts would then be wrong)."""
    if len(al) < 3: return False
    back = sum(1 for a, b in zip(al, al[1:]) if b[1] < a[1] - .02)
    short = sum(1 for _, s, e in al if e - s < .075)
    return back >= 1 or short >= max(3, len(al) * .4)


def by_energy(script, seg, a0, t0, t1, sr=16000):
    """Fallback timing: spread the words over the voiced frames of the line, by letter count,
    so pauses (commas, full stops) stay silent instead of being given to a word."""
    hop = int(.01 * sr)
    rms = np.array([np.sqrt(np.mean(seg[i:i + hop] ** 2) + 1e-12) for i in range(0, max(1, len(seg) - hop), hop)])
    thr = max(rms.max() * .08, np.percentile(rms, 20) * 2)
    voiced = rms > thr
    times = a0 + np.arange(len(rms)) * .01
    keep = (times >= t0 - .05) & (times <= t1 + .05) & voiced
    vt = times[keep]
    if len(vt) < 5: raise ValueError('Insufficient voiced audio for energy timing')
    lens = np.array([max(1, len(norm(w))) for w in script], float); edges = np.concatenate([[0], np.cumsum(lens)]) / lens.sum()
    idx = lambda f: vt[min(len(vt) - 1, int(f * (len(vt) - 1)))]
    out = []
    for k, w in enumerate(script):
        s, e = idx(edges[k]), idx(edges[k + 1]) + .01
        out.append((w, round(float(s), 3), round(float(max(e, s + .05)), 3)))
    return out


def recover(script,transcribe,seg,a0,t0,t1):
    attempts=[]
    for prompt in (' '.join(script),None):
        heard=transcribe(prompt);al=align(script,heard,t0,t1) if heard else []
        # Clamp before checking, because out-of-line words can collapse at the line edge.
        al=[(w,max(t0,min(s,t1)),max(t0,min(e,t1))) for w,s,e in al]
        bad=not al or any(not np.isfinite([s,e]).all() or e<=s for _,s,e in al) or degenerate(al)
        attempts.append(dict(method='whisper_prompt' if prompt else 'whisper_without_prompt',heard=len(heard),degenerate=bad))
        if not bad:return al,attempts[-1]['method'],heard,attempts
    al=by_energy(script,seg,a0,t0,t1)
    al=[(w,max(t0,min(s,t1)),max(t0,min(e,t1))) for w,s,e in al]
    if degenerate(al) or any(e<=s for _,s,e in al):raise ValueError('Word timing remains collapsed after measured recovery')
    attempts.append(dict(method='energy_estimated',degenerate=False));return al,'energy_estimated',[],attempts

def main(build):
    from faster_whisper import WhisperModel
    B = Path(build)
    spoken = {c['id']: c['text'] for c in json.loads((B / 'story.json').read_text())['cues']}   # what was said
    cues = [dict(c, text=spoken.get(c['id'], c['text'])) for c in json.loads((B / 'caption-cues.json').read_text()) if c.get('text')]
    audio = load_wav(B / 'narration.wav'); sr = 16000
    try:model=WhisperModel(os.environ.get('ITSENDS_WHISPER_MODEL','small'),device='cpu',compute_type='int8',download_root=str(MODEL_DIR),local_files_only=True)
    except Exception:model=WhisperModel('base',device='cpu',compute_type='int8',download_root=str(MODEL_DIR),local_files_only=True)
    out = []; missed = 0
    for c in cues:
        a0 = max(0.0, c['start'] - .08); a1 = c['end'] + .08
        seg = audio[int(a0 * sr):int(a1 * sr)]
        script = c['text'].split()
        def transcribe(prompt):
            segments,_=model.transcribe(seg,language=os.environ.get('ITSENDS_MOTION_LANGUAGE','en'),word_timestamps=True,beam_size=5,initial_prompt=prompt,condition_on_previous_text=False,vad_filter=False)
            return [(w.word.strip(),a0+w.start,a0+w.end) for segment in segments for w in (segment.words or [])]
        al,method,heard,attempts=recover(script,transcribe,seg,a0,c['start'],c['end'])
        matched=sum(1 for w in script if norm(w) in {norm(h[0]) for h in heard});missed+=len(script)-matched
        out.append(dict(id=c['id'],speaker=c.get('speaker'),start=c['start'],end=c['end'],alignmentMethod=method,alignmentAttempts=attempts,
            words=[dict(w=w,start=s,end=e,timing='energy_estimated' if method=='energy_estimated' else 'measured' if norm(w) in {norm(h[0]) for h in heard} else 'interpolated') for w,s,e in al]))
        print(f"{c['id']:6s} {matched}/{len(script)} heard  " + ' '.join(f'{w}@{s:.2f}' for w, s, _ in al[:6]) + (' ...' if len(al) > 6 else ''))
    (B / 'words.json').write_text(json.dumps(out, indent=1))
    print(f'-> {B / "words.json"}  ({sum(len(c["words"]) for c in out)} words, {missed} timed by interpolation)')


if __name__ == '__main__':
    main(sys.argv[1])
