"""Attention hooks: deterministic sound at 50 ms and a matching first-frame visual.
The 12 HOUSE defaults rotate without repeats. Explicit built-in, custom WAV/MP3
and none choices are supported. Missing choice uses the project rotation;
use list_hooks / audition_hooks / save_hook to choose once and persist it.
"""
import json, sys
from pathlib import Path
import numpy as np
from audio_lib import T, noise, hp, bp, lp, SR

def _room(x, taps=((.011, .28), (.023, .18), (.037, .1))):
    x = x.copy()
    for dl, g in taps:
        k = int(dl * SR); x[k:] += g * x[:-k]
    return x

def _norm(x): return x / (np.abs(x).max() + 1e-9)

def _snap(bright=1.0, decay=.028, ring=2250):
    d = .12; t = T(d)
    click = hp(noise(.004), 2500) * np.linspace(1, 0, int(.004 * SR)) ** 2
    body = bp(noise(d), 1100 * bright, 4200 * bright) * np.exp(-t / decay)
    x = body + .35 * np.sin(2 * np.pi * ring * t) * np.exp(-t / .02); x[:len(click)] += 1.6 * click
    return _norm(_room(x))

def crisp_snap(): return _snap()

def double_snap():
    a = _snap(); out = np.zeros(int(.32 * SR)); out[:len(a)] += a; k = int(.17 * SR); out[k:k + len(a)] += .85 * a
    return _norm(out)

def studio_snap():
    x = _snap(bright=.75, decay=.04, ring=1700)
    return _norm(_room(x, ((.019, .35), (.041, .25), (.067, .16), (.097, .1))))

def whoosh_in():
    d = .32; t = T(d); u = t / d
    n = noise(d); x = np.zeros_like(n)
    for k in range(0, len(n), 256):                     # band rising from 400 Hz to 6 kHz, swelling in
        seg = n[k:k + 512]; f = 400 + 5600 * (k / len(n)) ** 1.6
        x[k:k + len(seg)] += bp(seg, f * .6, f * 1.4)[:len(seg)] * .5
    x *= np.sin(np.pi * np.clip(u * 1.05, 0, 1)) ** 1.5
    thump = .8 * np.sin(2 * np.pi * np.cumsum(90 * np.exp(-T(.18) * 14) + 45) / SR) * np.exp(-T(.18) / .05)
    out = np.zeros(int(.5 * SR)); out[:len(x)] += x; k = int(.3 * SR); out[k:k + len(thump)] += thump
    return _norm(out)

def swish_pop():
    d = .14; t = T(d)
    sw = hp(noise(d), 3000) * np.sin(np.pi * t / d) ** 2
    pop = np.sin(2 * np.pi * np.cumsum(np.linspace(900, 300, int(.06 * SR))) / SR) * np.exp(-T(.06) / .015)
    out = np.zeros(int(.3 * SR)); out[:len(sw)] += .7 * sw; k = int(.13 * SR); out[k:k + len(pop)] += pop
    return _norm(out)

def _tone(f, d, dec=.18):
    t = T(d); return (np.sin(2 * np.pi * f * t) + .3 * np.sin(4 * np.pi * f * t) + .12 * np.sin(6 * np.pi * f * t)) * np.exp(-t / dec) * np.minimum(1, t / .004)

def levelup_chime():                                     # the gamification nod: a quick rising arpeggio
    out = np.zeros(int(.7 * SR))
    for i, f in enumerate((659.3, 830.6, 987.8, 1318.5)):
        x = _tone(f, .45, .16); k = int(i * .065 * SR); out[k:k + len(x)] += x * (.7 + .1 * i)
    return _norm(_room(out, ((.03, .25), (.07, .15))))

def xp_coin():                                           # two-note coin collect
    out = np.zeros(int(.45 * SR)); a = _tone(987.8, .09, .05); b = _tone(1318.5, .35, .12)
    out[:len(a)] += a; k = int(.08 * SR); out[k:k + len(b)] += b
    return _norm(out)

def notif_pop():                                         # soft phone-notification pop
    x = np.sin(2 * np.pi * np.cumsum(np.linspace(520, 1250, int(.05 * SR))) / SR) * np.exp(-T(.05) / .02)
    y = _tone(1567.98, .25, .08) * .5
    out = np.zeros(int(.32 * SR)); out[:len(x)] += x; k = int(.05 * SR); out[k:k + len(y)] += y
    return _norm(out)

def shutter():                                           # camera shutter: two mechanical clicks
    c = lambda: hp(noise(.012), 1800) * np.exp(-T(.012) / .003)
    out = np.zeros(int(.2 * SR)); a = c(); out[:len(a)] += a; k = int(.07 * SR); b = c(); out[k:k + len(b)] += .8 * b
    return _norm(_room(out))

# ---- second batch (2026-11-05): impacts, textures, game sounds. All hit on the first frame (speech starts ~0.17 s).
def _drive(x, k=2.5): return np.tanh(k * x) / np.tanh(k)

def bass_drop():                                         # sub boom with harmonics so phones still hear it
    d = .7; t = T(d)
    body = np.sin(2 * np.pi * np.cumsum(38 + 90 * np.exp(-t * 9)) / SR) * np.exp(-t / .22)
    click = hp(noise(.006), 1500) * np.exp(-T(.006) / .0015)
    x = _drive(body, 3.0); x[:len(click)] += .6 * click
    return _norm(x)

def cinematic_boom():                                    # trailer "braam": low brass chord + sub, short enough for a hook
    d = .9; t = T(d); x = np.zeros_like(t)
    for f, a in ((55, 1), (82.4, .7), (110, .6), (164.8, .3)):
        ph = 2 * np.pi * f * t * (1 + .003 * np.sin(2 * np.pi * 5 * t))
        x += a * (2 * ((ph / (2 * np.pi)) % 1) - 1)    # saw
    x = lp(x, 900) * np.minimum(1, t / .015) * np.exp(-t / .38)
    sub = np.sin(2 * np.pi * np.cumsum(45 + 60 * np.exp(-t * 12)) / SR) * np.exp(-t / .3)
    return _norm(_room(_drive(.6 * x + sub, 2.0), ((.029, .3), (.061, .2), (.11, .12))))

def record_scratch():                                    # vinyl scratch: forward-back hand motion
    d = .26; t = T(d)
    hand = np.where(t < .1, np.sin(np.pi * t / .1), -np.sin(np.pi * (t - .1) / .16))
    f = 260 + 1100 * np.abs(hand); ph = np.cumsum(f) / SR
    saw = 2 * (ph % 1) - 1
    grit = bp(noise(d), 700, 5000) * (.4 + np.abs(hand))
    x = (.55 * saw + .6 * grit) * np.minimum(1, t / .005) * np.minimum(1, (d - t) / .02)
    return _norm(x)

def glitch():                                            # digital stutter: chopped square bursts + bit-crushed noise
    r = np.random.default_rng(11); out = np.zeros(int(.3 * SR)); k = 0
    for i in range(7):
        n = int((.018 + .012 * (i % 2)) * SR); f = r.choice([180, 330, 660, 1320, 2640])
        seg = np.sign(np.sin(2 * np.pi * f * T(n / SR))) * .5 + np.round(noise(n / SR) * 3) / 6
        out[k:k + n] += seg * (1 - i / 9); k += n + int((.006 if i % 3 else .016) * SR)
    return _norm(out)

def hand_clap():                                         # one tight clap (three micro-bursts + room)
    out = np.zeros(int(.25 * SR))
    for k, g in ((0, .7), (.009, .85), (.019, 1.0)):
        b = bp(noise(.012), 900, 3200) * np.exp(-T(.012) / .004); i = int(k * SR); out[i:i + len(b)] += g * b
    tail = bp(noise(.16), 1000, 2800) * np.exp(-T(.16) / .045); i = int(.024 * SR); out[i:i + len(tail)] += .45 * tail
    return _norm(_room(out))

def heartbeat():                                         # lub-dub (tension / "what if my avatar levels down")
    def thump(f, d): t = T(d); return _drive(np.sin(2 * np.pi * np.cumsum(f * (1 + .8 * np.exp(-t * 40))) / SR) * np.exp(-t / .07), 2.5)
    out = np.zeros(int(.5 * SR)); a = thump(58, .25); b = thump(52, .25)
    out[:len(a)] += a; i = int(.19 * SR); out[i:i + len(b)] += .75 * b
    return _norm(out)

def typewriter_ding():                                   # two key clacks + carriage bell
    out = np.zeros(int(.8 * SR))
    for k in (0, .085):
        c = hp(noise(.02), 1500) * np.exp(-T(.02) / .004) + .4 * np.sin(2 * np.pi * 180 * T(.02)) * np.exp(-T(.02) / .006)
        i = int(k * SR); out[i:i + len(c)] += c
    d = _tone(2093, .6, .25) * .55; i = int(.16 * SR); out[i:i + len(d)] += d
    return _norm(_room(out))

def bubble_pop():                                        # mouth-pop / bubble: fast upward blip
    out = np.zeros(int(.2 * SR))
    for k, (f0, f1, g) in ((0, (350, 1500, 1)), (.07, (500, 1900, .45))):
        n = int(.035 * SR); x = np.sin(2 * np.pi * np.cumsum(np.geomspace(f0, f1, n)) / SR) * np.exp(-T(.035) / .01)
        i = int(k * SR); out[i:i + n] += g * x
    return _norm(out)

def level_down():                                        # game "fail": three falling notes (the level-down fear)
    out = np.zeros(int(.75 * SR))
    for i, (f, d) in enumerate(((392, .14), (370, .14), (349, .42))):
        t = T(d); vib = 1 + (.012 * np.sin(2 * np.pi * 6 * t) if i == 2 else 0)
        sq = np.tanh(3 * np.sin(2 * np.pi * np.cumsum(f * vib) / SR)) * np.minimum(1, t / .01) * np.exp(-t / (d * .9))
        k = int(i * .15 * SR); out[k:k + len(sq)] += lp(sq, 2500)
    return _norm(out)

def clock_tick():                                        # tick-tock: time is passing
    out = np.zeros(int(.5 * SR))
    for k, f in ((0, 3200), (.24, 2300)):
        c = hp(noise(.01), 2000) * np.exp(-T(.01) / .002) + .7 * np.sin(2 * np.pi * f * T(.03)[:int(.01 * SR)]) * np.exp(-T(.01) / .003)
        i = int(k * SR); out[i:i + len(c)] += c
    return _norm(_room(out, ((.013, .3), (.029, .2))))

HOOKS = {  # name: (synth, visual, label, gain)
    'crisp_snap':    (crisp_snap, 'punch', 'Crisp snap', .9),
    'double_snap':   (double_snap, 'punch', 'Double snap', .85),
    'studio_snap':   (studio_snap, 'punch', 'Studio snap (roomier)', .9),
    'whoosh_in':     (whoosh_in, 'whip', 'Whoosh in + soft hit', .8),
    'swish_pop':     (swish_pop, 'punch', 'Swish + pop', .8),
    'levelup_chime': (levelup_chime, 'glow', 'Level-up chime', .6),
    'xp_coin':       (xp_coin, 'glow', 'XP coin', .6),
    'notif_pop':     (notif_pop, 'punch', 'Notification pop', .7),
    'shutter':       (shutter, 'punch', 'Camera shutter', .8),
    'bass_drop':      (bass_drop, 'shake', 'Bass drop', .7),
    'cinematic_boom': (cinematic_boom, 'shake', 'Cinematic boom', .7),
    'record_scratch': (record_scratch, 'freeze', 'Record scratch', .6),
    'glitch':         (glitch, 'glitch', 'Digital glitch', .5),
    'hand_clap':      (hand_clap, 'punch', 'Hand clap', .85),
    'heartbeat':      (heartbeat, 'pulse', 'Heartbeat', .55),
    'typewriter_ding': (typewriter_ding, 'punch', 'Typewriter + ding', .6),
    'bubble_pop':     (bubble_pop, 'punch', 'Bubble pop', .65),
    'level_down':     (level_down, 'dim', 'Level-down (game fail)', .35),
    'clock_tick':     (clock_tick, 'punch', 'Clock tick-tock', 1.0),
}
# The house library: twelve hooks chosen by ear.
# New users get these as defaults; they can add their own (assets/hooks/) or use none.
HOUSE = ['whoosh_in', 'swish_pop', 'levelup_chime', 'xp_coin', 'notif_pop', 'shutter',
         'bass_drop', 'heartbeat', 'typewriter_ding', 'bubble_pop', 'level_down', 'clock_tick']
MOODS = {  # what each hook suits; --assign matches these against the film's first line + feature
    'whoosh_in': ['quiet', 'alone', 'arrive', 'home', 'enter', 'step'],
    'swish_pop': ['tabs', 'app', 'open', 'switch', 'quick', 'install'],
    'levelup_chime': ['level', 'prestige', 'evolve', 'avatar', 'win', 'unlock'],
    'xp_coin': ['xp', 'rare', 'reward', 'earn', 'stake', 'coin'],
    'notif_pop': ['group', 'chat', 'friends', 'message', 'invite', 'community'],
    'shutter': ['week', 'report', 'snapshot', 'review', 'look back', 'photo'],
    'bass_drop': ['urgent', 'everything', 'nothing', 'priority', 'sort', 'boom'],
    'heartbeat': ['honest', 'fear', 'lose', 'partner', 'quit', 'nervous'],
    'typewriter_ding': ['list', 'things', 'done', 'tasks', 'write', 'big 3'],
    'bubble_pop': ['journal', 'private', 'secret', 'never post', 'thoughts', 'soft'],
    'level_down': ['again', 'skip', 'fail', 'broke', 'habit', 'streak'],
    'clock_tick': ['hours', 'time', 'clock', 'today', 'minutes', 'late'],
}
HOOK_DIR = Path(__file__).resolve().parent.parent / 'assets' / 'hooks'


def _load_wav(path):
    import soundfile as sf
    x, sr = sf.read(str(path), dtype='float32', always_2d=True); x = x.mean(1)
    if sr != SR: x = np.interp(np.linspace(0, len(x) - 1, int(len(x) * SR / sr)), np.arange(len(x)), x).astype(np.float32)
    return _norm(x)


def visual_kind(h):
    if not h or isinstance(h,str) and h.lower() in ('none','off','no'):return None
    if isinstance(h,dict):return h.get('visual','punch')
    return HOOKS[h][1] if h in HOOKS else 'punch'

def visual(img, t, name, W, H):
    """first-frames accent for the hook (img: PIL RGB frame, t: film seconds)"""
    from PIL import Image
    from kit import smooth, clamp, hblur
    kind = visual_kind(name)
    if kind == 'punch' and t < .45:
        z = 1 + .07 * (1 - smooth(t / .45))
        w2, h2 = W / z, H / z
        img = img.resize((W, H), Image.Resampling.BICUBIC, box=((W - w2) / 2, (H - h2) / 2, (W + w2) / 2, (H + h2) / 2))
        fl = clamp(1 - abs(t - .06) / .09) * .22
        if fl > 0: img = Image.blend(img, Image.new('RGB', (W, H), (255, 244, 225)), fl)
    elif kind == 'whip' and t < .38:
        u = smooth(t / .32); dx = int(W * .55 * (1 - u))
        moved = Image.new('RGB', (W, H)); moved.paste(img, (dx, 0)); img = hblur(moved, 90 * (1 - u))
    elif kind == 'shake' and t < .6:                   # impact shake: zoomed slightly so edges never show
        import math
        a = math.exp(-t / .14); z = 1.05
        dx = W * .018 * a * math.sin(t * 2 * math.pi * 17); dy = H * .010 * a * math.sin(t * 2 * math.pi * 13 + 1.3)
        w2, h2 = W / z, H / z; x0 = (W - w2) / 2 + dx; y0 = (H - h2) / 2 + dy
        img = img.resize((W, H), Image.Resampling.BICUBIC, box=(x0, y0, x0 + w2, y0 + h2))
    elif kind == 'glitch' and t < .4:                   # RGB split + shifted bands; seeded by frame time (same in every process)
        import numpy as _np
        a = _np.asarray(img).copy(); r = _np.random.default_rng(int(t * 1000) + 7); k = int(W * .012 * (1 - t / .4)) + 1
        a[..., 0] = _np.roll(a[..., 0], k, 1); a[..., 2] = _np.roll(a[..., 2], -k, 1)
        for _ in range(4):
            y = int(r.integers(0, H - 40)); h = int(r.integers(8, 60)); a[y:y + h] = _np.roll(a[y:y + h], int(r.integers(-W // 12, W // 12)), 1)
        img = Image.fromarray(a)
    elif kind == 'pulse' and t < .6:                    # two zoom bumps on the lub-dub
        import math
        bump = lambda c: math.exp(-((t - c) / .05) ** 2)
        z = 1 + .045 * (bump(.07) + .7 * bump(.26)); w2, h2 = W / z, H / z
        img = img.resize((W, H), Image.Resampling.BICUBIC, box=((W - w2) / 2, (H - h2) / 2, (W + w2) / 2, (H + h2) / 2))
    elif kind == 'freeze' and t < .32:                  # the scratch "stops the tape": first frame held, slightly desaturated
        from PIL import ImageEnhance
        img = ImageEnhance.Color(img).enhance(.55)
    elif kind == 'dim' and t < .8:                      # game-over dim that lifts as the first line lands
        from PIL import ImageEnhance
        a = .5 * (1 - smooth(t / .8))
        img = ImageEnhance.Brightness(ImageEnhance.Color(img).enhance(1 - a)).enhance(1 - .6 * a)
    elif kind == 'glow' and t < .7:
        a = clamp(1 - abs(t - .12) / .5) * .28
        img = Image.blend(img, Image.new('RGB', (W, H), (255, 200, 110)), a)
    return img




AT=.05
VISUALS={'punch','whip','glow','shake','glitch','pulse','freeze','dim','none'}
def hook_file(root,name):
    p=(Path(root)/name).resolve();base=Path(root).resolve()
    if not p.is_relative_to(base) or p.suffix.lower() not in {'.wav','.mp3'} or not p.is_file() or p.stat().st_size>5000000:raise ValueError('Choose one owned WAV/MP3 inside this workspace, at most 5 MB')
    return p

def resolve(h,root=None):
    import hashlib,math,subprocess,os,audio_lib
    if not h or isinstance(h,str) and h.lower() in ('none','off','no'):return None
    if isinstance(h,str) and h in HOOKS:
        fn,visual,label,gain=HOOKS[h];previous=audio_lib.rng;audio_lib.rng=np.random.default_rng(int(hashlib.sha256(h.encode()).hexdigest()[:8],16))
        try:sound=fn()
        finally:audio_lib.rng=previous
        return dict(name=h,sound=sound,visual=visual,gain=gain,label=label)
    if isinstance(h,str):
        name=h;h=dict(file='assets/hooks/'+name+'.wav')
        meta=(Path(root)/h['file']).with_suffix('.json') if root else None
        if meta and meta.is_file():
            if not meta.resolve().is_relative_to(Path(root).resolve()) or meta.stat().st_size>4000:raise ValueError('Unsafe hook metadata')
            h.update(json.loads(meta.read_text()));h['file']='assets/hooks/'+name+'.wav'
    if not isinstance(h,dict) or not root:raise ValueError('Custom hooks need a selected workspace and file')
    visual=h.get('visual','punch');gain=h.get('gain',.8)
    if visual not in VISUALS or not isinstance(gain,(int,float)) or not math.isfinite(gain) or not 0<=gain<=1.2:raise ValueError('Invalid hook visual/gain')
    p=hook_file(root,h['file']);fmt='mp3' if p.suffix.lower()=='.mp3' else 'wav'
    command=[os.environ.get('ITSENDS_MOTION_FFMPEG','ffmpeg'),'-v','error','-protocol_whitelist','file,pipe','-f',fmt,'-i',str(p),'-t','3.01','-f','f32le','-ar',str(SR),'-ac','1','pipe:1']
    raw=subprocess.check_output(command,stderr=subprocess.PIPE);sound=np.frombuffer(raw,np.float32).copy()
    if not len(sound) or len(sound)>SR*3 or not np.isfinite(sound).all() or np.max(np.abs(sound))<1e-6:raise ValueError('Hook must contain sound and last at most 3 seconds')
    return dict(name=h.get('name',p.stem),file=str(p.relative_to(Path(root).resolve())),sound=_norm(sound),visual=visual,gain=float(gain),label=str(h.get('label',p.stem))[:100])

def assign(films,library=None,history=None):
    """Data-in/data-out rotation; no workspace scan or writes. Stable identity keeps reruns unchanged."""
    lib=list(library or HOUSE)
    if not lib or len(set(lib))!=len(lib) or any(h not in HOOKS for h in lib):raise ValueError('Invalid hook rotation library')
    used=[h for h in (history or []) if h in lib];free=[h for h in lib if h not in used[-(len(used)%len(lib)):]] if len(used)%len(lib) else list(lib)
    result=[]
    for i,film in enumerate(films):
        text=(' '.join(c.get('text','') for c in film.get('cues',[])[:2])+' '+film.get('feature',{}).get('name','')).lower()
        score=lambda h:sum(w in text for w in MOODS.get(h,[]))
        hook=min(free,key=lambda h:(-score(h),lib.index(h)));result.append((film.get('id',str(i)),hook,score(hook)));free.remove(hook)
        if not free:free=list(lib)
    return result
