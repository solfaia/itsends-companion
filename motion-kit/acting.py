"""Acting for the cast: named emotions, performances over time, and micro-expressions.

A shot gets a *performance*: a list of (seconds from shot start, emotion[, overrides]). The face eases
from one emotion to the next (~0.3 s), so nobody holds one frozen face for a whole shot.
On top, `micro()` adds what makes a face feel alive:
  - natural blinks every 2-5 s (sometimes a double blink), with real partial lid frames, and an extra
    blink on every change of thought (emotion change);
  - small eye darts (saccades) between fixations, quick moves then holds;
  - brows lifting on stressed words while talking (from the voice loudness);
  - a slight, slow drift of the smile so a held smile isn't a mask.

Rule of thumb for directing: one emotion per *thought*, 2-3 per line. A reaction starts the moment the
other person's line lands. Big expressions (shocked, delighted) are peaks, held < 1 s, then settle.
"""
import math
import numpy as np

KEYS = ('brow', 'brow_sad', 'brow_tilt', 'wide', 'lid', 'squint', 'eye_smile', 'droop', 'bags', 'smile', 'mouth_o', 'lx', 'ly', 'tilt')

EMOTIONS = {
    'neutral':     {},
    'calm':        dict(smile=.15, lid=.1),
    'warm':        dict(smile=.45, eye_smile=.35, squint=.2),
    'happy':       dict(smile=.7, eye_smile=.55, squint=.3, brow=.15),
    'delighted':   dict(smile=.95, eye_smile=.95, brow=.3),
    'excited':     dict(smile=.85, eye_smile=.4, wide=.35, brow=.6),
    'amused':      dict(smile=.55, eye_smile=.5, brow_tilt=.35, squint=.25),
    'smug':        dict(smile=.5, eye_smile=.3, lid=.28, brow_tilt=.5),
    'confident':   dict(smile=.4, eye_smile=.25, brow=.1, squint=.15),
    'playful':     dict(smile=.6, eye_smile=.4, brow_tilt=-.45, squint=.2),
    'curious':     dict(brow=.45, brow_tilt=.3, smile=.1, wide=.15),
    'interested':  dict(brow=.3, smile=.25, wide=.1),
    'surprised':   dict(brow=.85, wide=.6, mouth_o=.35),
    'shocked':     dict(brow=1, wide=1, mouth_o=.75, smile=-.15),
    'disbelief':   dict(brow=.7, brow_tilt=.25, wide=.45, mouth_o=.2, smile=.05),
    'impressed':   dict(brow=.7, wide=.3, smile=.45, mouth_o=.15),
    'worried':     dict(brow_sad=.8, wide=.15, smile=-.3, droop=.2),
    'sad':         dict(brow_sad=1, lid=.3, droop=.6, smile=-.55, ly=.5),
    'tired':       dict(lid=.5, droop=.45, bags=.8, brow=-.05, smile=-.2, brow_sad=.2),
    'overwhelmed': dict(brow_sad=.75, wide=.25, smile=-.45, droop=.25, bags=.4),
    'frustrated':  dict(brow=-.7, squint=.35, smile=-.4),
    'focused':     dict(brow=-.35, squint=.3, lid=.12),
    'thinking':    dict(brow=.2, brow_tilt=.45, squint=.2, lx=-.55, ly=-.6),
    'sincere':     dict(brow_sad=.25, smile=.25, eye_smile=.15),
    'reassuring':  dict(brow_sad=.2, smile=.4, eye_smile=.35, lid=.1),
    'relieved':    dict(smile=.55, eye_smile=.4, lid=.25, brow_sad=.15),
    'proud':       dict(smile=.6, eye_smile=.45, lid=.15, brow=.15),
    'eager':       dict(brow=.45, wide=.2, smile=.5, eye_smile=.2),
}

def params(name, over=None):
    p = {k: 0.0 for k in KEYS}
    p.update(EMOTIONS[name])
    if over: p.update(over)
    return p

def _sm(t): t = 0.0 if t < 0 else 1.0 if t > 1 else t; return t * t * (3 - 2 * t)

def perform(perf, t, tr=.3):
    """perf: [(t0, emotion) or (t0, emotion, overrides)], t: seconds from shot start."""
    keys = [(k[0], params(k[1], k[2] if len(k) > 2 else None)) for k in perf]
    cur = keys[0][1]
    for i in range(1, len(keys)):
        t1, p1 = keys[i]
        if t < t1: break
        u = _sm((t - t1) / tr)
        cur = {k: cur[k] + (p1[k] - cur[k]) * u for k in KEYS}
    return cur

class Micro:
    """Deterministic per-character micro-expression schedule over the whole film."""
    def __init__(self, seed, length=120.0, change_times=()):
        rng = np.random.default_rng(seed)
        bl, t = [], rng.uniform(.4, 1.6)
        while t < length:
            bl.append(t)
            if rng.random() < .15: bl.append(t + .26)            # double blink
            t += rng.uniform(2.2, 5.0)
        for c in change_times:                                   # a blink on a change of thought
            if all(abs(c - b) > .7 for b in bl): bl.append(c + .04)
        self.blinks = sorted(bl)
        sc, t = [], 0.0
        while t < length:                                        # saccades: (time, dx, dy)
            sc.append((t, rng.uniform(-.2, .2), rng.uniform(-.12, .1)))
            t += rng.uniform(.45, 1.7)
        self.sacc = sc
        self.ph = rng.uniform(0, 6.28)

    def blink(self, t):
        v = 0.0
        for b in self.blinks:
            dt = t - b
            if 0 <= dt < .17:   # close .06, hold .03, open .08
                v = max(v, dt / .06 if dt < .06 else 1.0 if dt < .09 else 1 - (dt - .09) / .08)
            elif b > t: break
        return max(0.0, min(1.0, v))

    def gaze(self, t):
        prev = self.sacc[0]
        for s in self.sacc:
            if s[0] > t: break
            prev_s, prev = prev, s
        # quick move (.05 s) from the previous fixation
        i = self.sacc.index(prev)
        a = self.sacc[i - 1] if i else prev
        u = _sm((t - prev[0]) / .05)
        return a[1] + (prev[1] - a[1]) * u, a[2] + (prev[2] - a[2]) * u

def face_at(perf, t_shot, t_film, micro, talk_env=0.0, talking=False, gaze_scale=1.0):
    """Full expression kwargs for the rigs at this frame."""
    p = perform(perf, t_shot)
    gx, gy = micro.gaze(t_film)
    big = max(p['wide'], p['eye_smile'] - .6)                      # peaks hold the gaze steadier
    gs = gaze_scale * (1 - .6 * max(0, big))
    out = {k: p[k] for k in KEYS if k not in ('lx', 'ly', 'tilt')}
    out['look'] = (p['lx'] + gx * gs, p['ly'] + gy * gs)
    out['blink'] = micro.blink(t_film) if p['eye_smile'] < .85 else 0.0
    out['smile'] = p['smile'] + .05 * math.sin(t_film * .9 + micro.ph)
    if talking:
        out['brow'] = p['brow'] + .28 * max(0.0, talk_env - .55)    # brows lift on stressed words
    out['tilt'] = p['tilt']
    return out
