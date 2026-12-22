"""Voice a dialogue script with the free local Kokoro voices (the same story.json format as `gemini-tts script`).

python src/voice_script.py story.json -o narration.wav --cues-out caption-cues.json [--engine kokoro|gemini]

story.json: {"speakers": {"him": {"voice": "Puck", "kokoro": "am_michael", "kokoro_speed": 1.1, "style": "..."},
                          "her": {"voice": "Sulafat", "kokoro": "af_heart"}},
             "gap": 0.18, "tail": 2.2,
             "cues": [{"id", "speaker", "text", "caption"?, "gap"?, "at"?, "with_prev"?, "offset"?, "direction"?}]}
- engine gemini: hands the file to `gemini-tts script` (style + per-line direction = acting in the voice).
- engine kokoro: free, offline, 54 voices (af_/bf_ = female US/UK, am_/bm_ = male US/UK, plus es, fr, hi, it, ja, pt, zh).
  Kokoro has no style prompt, so emotion comes from the words, punctuation and speed. Tags like <short pause> become
  pauses; ALL-CAPS emphasis is lowered (Kokoro would spell it).
Lines chain one after another with `gap` (seconds of silence), unless a cue has an absolute `at`;
`with_prev` starts a line together with the previous one (+offset), for words said in unison.
Output: 24 kHz mono WAV + cues [{id, start, end, text, speaker, voice}] with the real spoken times.
"""
import argparse, json, os, re, subprocess, sys, hashlib
os.environ['ORT_DISABLE_TELEMETRY'] = os.environ['HF_HUB_DISABLE_TELEMETRY'] = '1'  # before any speech library loads: no usage data to Microsoft or Hugging Face
from pathlib import Path
import numpy as np, soundfile as sf

SR = 24000
RUNTIME = Path(os.environ.get('ITSENDS_VOICE_RUNTIME',str(Path.home()/'.local/share/itsends-voice-runtime')))
DEFAULT_KOKORO = {'him': 'am_michael', 'her': 'af_heart'}
KEEP_CAPS = {'AI', 'XP', 'PDF', 'DM', 'DMs', 'MCP', 'OK', 'API', 'UI', 'TV'}

def clean(text):
    t = re.sub(r'<\s*long pause\s*>', '... ', text)
    t = re.sub(r'<\s*short pause\s*>', ', ', t)
    t = re.sub(r'<[^>]+>', '', t)
    t = re.sub(r'\b([A-Z]{2,})\b', lambda m: m.group(1) if m.group(1) in KEEP_CAPS else m.group(1).lower(), t)
    return re.sub(r'\s+', ' ', t).strip()

# ---------- directed Kokoro: phrase-level pace and pitch from punctuation + the line's direction ----------
EMO = [  # (keywords in the line's direction, pitch semitones, speed factor, gain dB)
    (('excited', 'delight', 'disbelief', 'surprise', 'wow', 'thrill', 'energetic', 'kid discovering'), 2.2, 1.07, 1.5),
    (('worried', 'concern', 'serious', 'quiet', 'real worry'), -1.6, .94, -1.0),
    (('exasperated', 'sigh', 'wry', 'tired', 'overwhelmed', 'comic'), -1.5, .95, -.5),
    (('sincere', 'reassuring', 'promise', 'calm', 'soft', 'gentle', 'trust', 'slower'), -1.0, .93, -1.0),
    (('bright', 'punchy', 'playful', 'teasing', 'smile', 'smug', 'grin', 'confident', 'eager', 'won over', 'happy', 'decisive'), 1.0, 1.04, .8),
    (('proud', 'cinematic', 'brand', 'warm'), .4, .98, .3),
]

def line_emotion(c):
    d = (c.get('direction', '') + ' ' + c.get('style', '')).lower()
    for keys, st, sp, g in EMO:
        if any(k in d for k in keys): return st, sp, g
    return 0.0, 1.0, 0.0

def phrases(text):
    """Split only where acting needs it: after ellipses and after short interjections ("Wait." "Yep." "Oh!").
    Normal sentences stay together so Kokoro keeps its own sentence melody."""
    parts = re.findall(r'[^.!?…]+(?:\.\.\.|…|[.!?]+)?', text)
    parts = [p.strip() for p in parts if p.strip()]
    out = []
    for p in parts:
        if out and not (out[-1].endswith(('...', '…')) or len(out[-1].split()) <= 2) and not len(p.split()) <= 2:
            out[-1] = out[-1] + ' ' + p
        else:
            out.append(p)
    return out

def shift(a, st):
    if abs(st) < .05: return a
    r = 2 ** (st / 12)
    p = subprocess.run(['ffmpeg', '-loglevel', 'error', '-f', 'f32le', '-ar', str(SR), '-ac', '1', '-i', '-',
                        '-af', f'asetrate={SR * r:.1f},aresample={SR},atempo={1 / r:.5f}', '-f', 'f32le', '-ar', str(SR), '-ac', '1', '-'],
                       input=a.astype(np.float32).tobytes(), capture_output=True)
    return np.frombuffer(p.stdout, np.float32).copy() if not p.returncode and p.stdout else a

POLISH = ('highpass=f=75,equalizer=f=220:t=q:w=1:g=1.5,equalizer=f=3200:t=q:w=1.2:g=2.5,deesser=i=0.3,'
          'acompressor=threshold=-20dB:ratio=2.5:attack=8:release=120:makeup=2,aecho=0.8:0.85:28|47:0.10|0.06')

def polish(a):
    p = subprocess.run(['ffmpeg', '-loglevel', 'error', '-f', 'f32le', '-ar', str(SR), '-ac', '1', '-i', '-', '-af', POLISH,
                        '-f', 'f32le', '-ar', str(SR), '-ac', '1', '-'], input=a.astype(np.float32).tobytes(), capture_output=True)
    return np.frombuffer(p.stdout, np.float32).copy() if not p.returncode and p.stdout else a

def directed(tts, text, voice, speed, lang, c):
    """Synthesize phrase by phrase: question phrases rise, exclamations lift and quicken, ellipses slow and pause."""
    st0, sp0, g0 = line_emotion(c)
    over = c.get('kokoro_direct', {})
    st0 += over.get('pitch', 0); sp0 *= over.get('speed', 1)
    out = []
    ps = phrases(text) or [text]
    for i, ph in enumerate(ps):
        st, sp, pause = st0, sp0, .12
        if ph.endswith('?'): st += .8; sp *= 1.03; pause = .14
        elif ph.endswith('!'): st += .7; sp *= 1.05; pause = .12
        elif ph.endswith(('...', '…')): sp *= .94; pause = .34
        elif len(ph.split()) <= 2: sp *= 1.04; pause = .22            # "Wait." "Yep." "None."
        a, _ = tts.create(ph, voice=voice, speed=max(.7, min(1.4, speed * sp)), lang=lang)
        a = shift(np.asarray(a, np.float32), st) * (10 ** (g0 / 20))
        out.append(a)
        if i < len(ps) - 1: out.append(np.zeros(int(pause * SR), np.float32))
    return np.concatenate(out)

def natural_gap(prev, c, gap0):
    """Conversation timing: quick comebacks, a beat after questions, a breath before a reveal."""
    if 'gap' in c: return c['gap']
    words = len(clean(c['text']).split())
    if prev is not None and prev['text'].rstrip().endswith('?'): return .12
    if words <= 3: return .08
    return gap0

def kokoro(story, out, cues_out):
    from kokoro_onnx import Kokoro
    tts=None
    spk = story.get('speakers', {})
    gap0 = story.get('gap', .18)
    pieces, cues, t, prev_start = [], [], 0.0, 0.0
    for i, c in enumerate(story['cues']):
        sp = spk.get(c.get('speaker'), {})
        voice = sp.get('kokoro') or DEFAULT_KOKORO.get(c.get('speaker'), 'af_heart')
        speed = c.get('kokoro_speed', sp.get('kokoro_speed', story.get('kokoro_speed', 1.1)))
        lang = story.get('phonemeLanguage') or {'a':'en-us','b':'en-gb','e':'es','f':'fr-fr','h':'hi','i':'it','j':'ja','p':'pt-br','z':'cmn'}.get(voice[0],'en-us')
        vobj=voice  # blends
        cache=Path(os.environ.get('ITSENDS_VOICE_CACHE',str(Path(out).parent/'voice-lines')));cache.mkdir(parents=True,exist_ok=True)
        key=hashlib.sha256(json.dumps([clean(c['text']),voice,speed,lang,False,False,json.loads((Path(__file__).parent/'runtime.json').read_text())['models']]).encode()).hexdigest();cached=cache/(key+'.wav')
        if cached.is_file():
            audio,sr=sf.read(cached);audio=np.asarray(audio,np.float32)
        else:
            if tts is None:tts=Kokoro(str(RUNTIME/'kokoro.onnx'),str(RUNTIME/'voices.bin'))
            if voice not in set(tts.get_voices()):raise ValueError('Kokoro voice is not installed: '+voice)
        if cached.is_file():pass
        elif story.get('kokoro_direct', False):   # owner's ear test 2026-11-04: plain Kokoro won
            audio = directed(tts, clean(c['text']), vobj, speed, lang, c)
        else:
            audio, sr = tts.create(clean(c['text']), voice=vobj, speed=speed, lang=lang)
            audio = np.asarray(audio, np.float32)
        if not cached.exists():sf.write(cached,audio,SR,subtype='PCM_16');os.chmod(cached,0o600)
        nz = np.where(np.abs(audio) > .01)[0]
        if len(nz): audio = audio[max(0, nz[0] - int(.03 * SR)): nz[-1] + int(.06 * SR)]
        if c.get('with_prev') and cues:
            start = prev_start + c.get('offset', 0.0)
        elif 'at' in c:
            start = float(c['at'])
        else:
            start = t + (natural_gap(story['cues'][i - 1] if i else None, c, gap0) if i else 0.0)
        pieces.append((start, audio))
        end = start + len(audio) / SR
        cues.append(dict(id=c['id'], start=round(start, 3), end=round(end, 3), text=c.get('caption', c['text']) if c.get('caption', None) != '' else '',
                         speaker=c.get('speaker'), voice=voice))
        print(f"{c['id']:10s} {voice:10s} {start:6.2f} -> {end:6.2f}  ({end - start:4.2f}s)", flush=True)
        prev_start = start
        t = max(t, end)
    total = t + story.get('tail', 2.2)
    mix = np.zeros(int(total * SR) + SR, np.float32)
    for s, a in pieces:
        k = int(s * SR); mix[k:k + len(a)] += a
    mix = mix[:int(total * SR)]
    if story.get('kokoro_polish', False): mix = polish(mix)
    mix = np.clip(mix, -1, 1)
    Path(out).parent.mkdir(parents=True, exist_ok=True)
    sf.write(out, mix, SR, subtype='PCM_16')
    if cues_out: Path(cues_out).write_text(json.dumps(cues, indent=1) + '\n')
    print(f'{out}  {total:.2f}s  (Kokoro, local, free)')

if __name__ == '__main__':
    ap = argparse.ArgumentParser(); ap.add_argument('story'); ap.add_argument('-o', '--out', required=True)
    ap.add_argument('--cues-out'); ap.add_argument('--engine', default='kokoro', choices=['kokoro', 'gemini'])
    a = ap.parse_args()
    if a.engine == 'gemini':
        sys.exit(subprocess.run(['gemini-tts', 'script', a.story, '-o', a.out] + (['--cues-out', a.cues_out] if a.cues_out else [])).returncode)
    kokoro(json.loads(Path(a.story).read_text()), a.out, a.cues_out)
