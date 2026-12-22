"""Mouth kit: classic animation lip sync (a fixed mouth shape per sound) + mouth micro-expressions, for any rig.

1. VISEMES: the studio set (Preston Blair / Hanna-Barbera, as in Rhubarb Lip Sync) plus SH:
     X rest · A  M B P (lips pressed) · B  K S T D N EE (teeth together, lips apart) · C  EH AE UH (open)
     D  AA AY (wide open) · E  AW ER R (open, a little round) · F  OO OW W (puckered) · G  F V (lip under top teeth)
     H  L TH (tongue up) · SH  SH CH J (lips flared forward, teeth showing)
   Each shape is a set of parameters (jaw, width, round, teeth_top, teeth_bot, tongue, tuck, press, protrude),
   so shapes BLEND instead of popping.
2. TIMING: every word in words.json -> phonemes (eSpeak NG via phonemizer, offline) -> visemes spread over the
   word's measured time by typical phoneme length. Coarticulation (Cohen-Massaro style): each sound pulls the mouth
   towards its shape with a dominance; lip closures (M B P) and F/V must always hit, vowels shape the rest. The
   picture leads the sound by 40 ms (reads as in sync). Jaw opening scales with the syllable's loudness.
3. MOUTH MICRO-EXPRESSIONS (like the eye micros): lips part in a small breath before a line, press together after
   it, the corners drift asymmetrically, and listeners now and then press or purse their lips. Emotion smile lifts
   or drops the corners while talking.

Use:  M = mouthkit.Track(build_dir, loud=fn)   p = M.at('her', t, smile=.3, mouth_o=0)   rig(..., vis=p)
      rig mouth:  if mouthkit.visible(p): mouthkit.draw(d, poly, H, SS, cy, half_width, p, cols)  else closed mouth
Sheet: python src/viseme_sheet.py -> review/cast/visemes-<character>.png
"""
import json, math, os, bisect
from pathlib import Path
import numpy as np

SHAPES = {   #   jaw  width round teeth_t teeth_b tongue tuck press protrude
    'X':  dict(jaw=.0,  width=1.0,  round=.2, teeth_top=0,  teeth_bot=0,  tongue=0,  tuck=0, press=0,  protrude=0),
    'A':  dict(jaw=.0,  width=.94,  round=.2, teeth_top=0,  teeth_bot=0,  tongue=0,  tuck=0, press=1,  protrude=.2),
    'B':  dict(jaw=.13, width=1.04, round=.05, teeth_top=.9, teeth_bot=.7, tongue=0, tuck=0, press=0,  protrude=0),
    'C':  dict(jaw=.42, width=1.0,  round=.3, teeth_top=.55, teeth_bot=.15, tongue=.2, tuck=0, press=0, protrude=0),
    'D':  dict(jaw=.85, width=.96,  round=.45, teeth_top=.45, teeth_bot=0, tongue=.25, tuck=0, press=0, protrude=0),
    'E':  dict(jaw=.4,  width=.78,  round=.75, teeth_top=.2, teeth_bot=0,  tongue=.1, tuck=0, press=0,  protrude=.45),
    'F':  dict(jaw=.2,  width=.56,  round=1.0, teeth_top=0,  teeth_bot=0,  tongue=0,  tuck=0, press=0,  protrude=1),
    'G':  dict(jaw=.1,  width=.98,  round=.1, teeth_top=1,  teeth_bot=0,  tongue=0,  tuck=1, press=0,  protrude=0),
    'H':  dict(jaw=.38, width=.95,  round=.3, teeth_top=.6, teeth_bot=.3, tongue=1,  tuck=0, press=0,  protrude=0),
    'SH': dict(jaw=.2,  width=.74,  round=.6, teeth_top=.8, teeth_bot=.7, tongue=0,  tuck=0, press=0,  protrude=.75),
}
KEYS = list(SHAPES['X'])
EXPR_O = dict(SHAPES['E'], jaw=.6, width=.62, round=1, teeth_top=.1)      # the shocked / surprised round mouth

# IPA (eSpeak NG output) -> viseme.   Long marks and stress marks are dropped; diphthongs become two shapes.
IPA = {}
for ch in 'pbm': IPA[ch] = 'A'
for ch in 'tdkɡgnŋszɾʔhji': IPA[ch] = 'B'          # i = EE: teeth together, wide
for ch in 'ɪᵻɛæʌəeɐ': IPA[ch] = 'C'
for ch in 'ɑaɒ': IPA[ch] = 'D'
for ch in 'ɔɚɝɜɹro': IPA[ch] = 'E'
for ch in 'uʊwʍ': IPA[ch] = 'F'
for ch in 'fv': IPA[ch] = 'G'
for ch in 'lɫθð': IPA[ch] = 'H'
for ch in 'ʃʒ': IPA[ch] = 'SH'
VOWELS = set('iɪᵻɛæʌəeɐɑaɒɔɚɝɜouʊ')
DOM = dict(A=3.0, G=2.4, F=1.7, SH=1.5, H=1.1, C=1.0, D=1.1, E=1.0, B=.7, X=1.0)   # how hard a sound pulls the lips


_BACKEND = None
def phonemes(words):
    """['Watch', 'it'] -> ['wɑːtʃ', 'ɪt'] (eSpeak NG, offline)"""
    global _BACKEND
    if _BACKEND is None:
        import espeakng_loader
        os.environ.setdefault('ESPEAK_DATA_PATH', espeakng_loader.get_data_path())
        from phonemizer.backend.espeak.wrapper import EspeakWrapper
        EspeakWrapper.set_library(espeakng_loader.get_library_path()); EspeakWrapper.set_data_path(espeakng_loader.get_data_path())
        from phonemizer.backend import EspeakBackend
        _BACKEND = EspeakBackend(os.environ.get('ITSENDS_PHONEME_LANGUAGE','en-us'), with_stress=False, language_switch='remove-flags')
    clean = [''.join(c for c in w if c.isalnum() or c in "-'") or 'uh' for w in words]
    return _BACKEND.phonemize(clean, strip=True)


def word_visemes(ipa, t0, t1):
    """one word's IPA -> [(start, end, viseme)] spread over [t0, t1] by typical sound length"""
    seq = []
    for ch in ipa:
        if ch == 'ː' and seq: seq[-1][1] += .5; continue
        v = IPA.get(ch)
        if v: seq.append([v, 1.5 if ch in VOWELS else (.9 if v == 'A' else 1.0)])
    if not seq: seq = [['C', 1.0]]
    tot = sum(w for _, w in seq); out = []; t = t0
    for v, w in seq:
        d = (t1 - t0) * w / tot; out.append((t, t + d, v)); t += d
    return out


def build(build_dir):
    """words.json -> visemes.json {speaker: [[start, end, viseme], ...]} (cached next to words.json)"""
    B = Path(build_dir); f = B / 'visemes.json'; wf = B / 'words.json'
    if f.exists() and wf.exists() and f.stat().st_mtime >= wf.stat().st_mtime: return json.loads(f.read_text())
    lines = json.loads(wf.read_text())
    allw = [w['w'] for ln in lines for w in ln['words']]
    ipas = phonemes(allw); k = 0; out = {}
    for ln in lines:
        seq = out.setdefault(ln.get('speaker') or 'x', [])
        for w in ln['words']:
            seq += [list(x) for x in word_visemes(ipas[k], w['start'], w['end'])]; k += 1
    tmp = B / f'visemes.{os.getpid()}.tmp'; tmp.write_text(json.dumps(out)); tmp.replace(f)
    return out


class MouthMicro:
    """Deterministic mouth micro-expressions per character (like acting.Micro for the eyes)."""
    def __init__(self, seed, lines, length):
        rng = np.random.default_rng(seed)
        self.ph = rng.uniform(0, 6.28, 4)
        self.lines = lines                                  # [(start, end)] of this character's lines
        ev, t = [], rng.uniform(1, 3)
        while t < length:                                   # listener lip press / purse / side pull
            ev.append((t, rng.choice(['press', 'purse', 'side']), rng.uniform(.35, .6), rng.choice([-1, 1])))
            t += rng.uniform(3.5, 7.5)
        self.events = ev

    def at(self, t, speaking):
        o = dict(corner_l=.05 * math.sin(t * .83 + self.ph[0]) + .03 * math.sin(t * 2.1 + self.ph[1]),
                 corner_r=.05 * math.sin(t * .71 + self.ph[2]) + .03 * math.sin(t * 1.9 + self.ph[3]), part=0.0, press=0.0, purse=0.0)
        for s, e in self.lines:
            if s - .4 <= t < s: o['part'] = max(o['part'], math.sin(math.pi * (t - s + .4) / .4))          # breath in
            if e < t <= e + .5: o['press'] = max(o['press'], .55 * math.sin(math.pi * (t - e) / .5))       # settle
        if not speaking:
            for s, kind, dur, side in self.events:
                if s <= t < s + dur:
                    b = math.sin(math.pi * (t - s) / dur)
                    if kind == 'press': o['press'] = max(o['press'], .6 * b)
                    elif kind == 'purse': o['purse'] = .6 * b
                    else: o['corner_l' if side < 0 else 'corner_r'] += .18 * b
                    break
        return o


class Track:
    """Per-speaker mouth parameters over the film."""
    LEAD = .04

    def __init__(self, build_dir, loud=None, length=120.0):
        self.v = build(build_dir)
        self.loud = loud or (lambda t: 1.0)
        lines = json.loads((Path(build_dir) / 'words.json').read_text())
        self.micro = {}
        for k, who in enumerate(sorted(self.v)):
            spans = [(l['start'], l['end']) for l in lines if (l.get('speaker') or 'x') == who]
            self.micro[who] = MouthMicro(31 + 7 * k, spans, length)
            seq = self.v[who]
            rest = []                                            # rest shapes in the gaps between words / lines
            for a, b in zip(seq, seq[1:]):
                if b[0] - a[1] > .09: rest.append([a[1], b[0], 'X'])
            if seq: rest += [[seq[0][0] - .5, seq[0][0], 'X'], [seq[-1][1], seq[-1][1] + .5, 'X']]
            self.v[who] = sorted(seq + rest)
        self.starts = {w: [x[0] for x in s] for w, s in self.v.items()}

    def raw(self, who, t):
        """blended viseme parameters (no emotion / micro); None when far from any speech"""
        seq = self.v.get(who)
        if not seq: return None
        i = bisect.bisect_left(self.starts[who], t - .35)
        acc = {k: 0.0 for k in KEYS}; ws = 0.0; near = False
        for s, e, vz in seq[i:i + 14]:
            if s > t + .35: break
            c, d = (s + e) / 2, e - s
            sig = min(.09, max(.03, .55 * d + .02))
            w = DOM[vz] * math.exp(-((t - c) / sig) ** 2)
            if s - .02 <= t <= e + .02: w += DOM[vz] * 2        # inside its own interval: it leads
            if vz != 'X' and abs(t - c) < .3: near = True
            for k in KEYS: acc[k] += w * SHAPES[vz][k]
            ws += w
        if ws < 1e-4 or not near: return None
        result={k:acc[k]/ws for k in KEYS}
        contacts=[(abs(t-(s+e)/2),vz) for s,e,vz in seq if vz in ('A','G') and abs(t-(s+e)/2)<=max(.021,(e-s)*.3)]
        if contacts:
            vz=min(contacts)[1]
            if vz=='A':result.update(press=1,jaw=0,teeth_top=0,teeth_bot=0)
            else:result.update(tuck=1,teeth_top=1)
        return result

    def at(self, who, t, smile=0.0, mouth_o=0.0, speaking=True):
        t = t + self.LEAD
        p = self.raw(who, t)
        talking = p is not None
        if p is None: p = dict(SHAPES['X'])
        else: p['jaw'] *= .7 + .45 * min(1.0, self.loud(t))         # loud syllables open wider
        if mouth_o > .05 and not talking:                          # expression: the shocked / surprised O
            p = {k: p[k] + (EXPR_O[k] - p[k]) * min(1, mouth_o) for k in KEYS}
        m = self.micro[who].at(t, talking) if who in self.micro else {}
        if not talking:
            p['jaw'] = max(p['jaw'], .06 * m.get('part', 0))
            p['press'] = max(p['press'], m.get('press', 0))
            if m.get('purse'): p['protrude'] = max(p['protrude'], m['purse']); p['width'] -= .15 * m['purse']
        p['corner_l'] = smile + m.get('corner_l', 0); p['corner_r'] = smile + m.get('corner_r', 0)
        p['smile'] = smile; p['talking'] = talking
        return p


def visible(p):
    """draw with the kit (otherwise the rig keeps its own closed / grin mouth)"""
    return p is not None and (p['jaw'] > .035 or p['press'] > .25 or p['tuck'] > .3 or p['protrude'] > .4)


def draw(d, poly, H, SS, cy, hw0, p, cols, lip_k=1.0):
    """Draw the mouth in the rig's face space (y up is negative). cols: lip, lip_sh, inner, teeth, tongue, line."""
    sm = p.get('smile', 0.0)
    hw = hw0 * p['width'] * (1 + .18 * max(0.0, sm))
    jaw = p['jaw'] * (1 - p['press'])
    ot, ob = .6 + 5 * jaw, .6 + 18.5 * jaw                     # upper lip moves a little, the jaw a lot
    if p['tuck'] > .3: ob = min(ob, 1.2)
    q = 1 + p['round']                                          # 1 = lens-shaped, 2 = round
    N = 26; us = [-1 + 2 * i / (N - 1) for i in range(N)]
    def off(u): return -7.5 * (p['corner_l'] if u < 0 else p['corner_r']) * abs(u) ** 2.5
    def f(u): return max(0.0, 1 - u * u) ** (1 / q)
    top = [(u * hw, cy - ot * f(u) + off(u)) for u in us]
    bot = [(u * hw, cy + ob * f(u) + off(u)) for u in us]
    thu = 4.6 * lip_k * (1 + .45 * p['protrude']) * (1 - .45 * p['press'])
    thl = 6.4 * lip_k * (1 + .45 * p['protrude']) * (1 - .35 * p['press'])
    up_out = [(x, y - thu * (.55 + .45 * f(u)) + 1.6 * math.exp(-(u / .13) ** 2) - .8 * math.exp(-((abs(u) - .28) / .1) ** 2))
              for (x, y), u in zip(top, us)]
    lo_out = [(x, y + thl * (.45 + .55 * f(u))) for (x, y), u in zip(bot, us)]
    if p['tuck'] > .3:                                          # F / V: lower lip rolls up under the top teeth
        lo_out = [(x, y - 1.2 * p['tuck'] * f(u)) for (x, y), u in zip(lo_out, us)]
    poly(top + up_out[::-1], cols['lip_sh'], H)                 # upper lip (in shade)
    poly(bot + lo_out[::-1], cols['lip'], H)                    # lower lip (catches the light)
    if jaw > .02 or p['tuck'] > .3:
        poly(top + bot[::-1], cols['inner'], H)                 # the dark inside
        span = [ (top[i], bot[i]) for i in range(3, N - 3)]
        if p['teeth_top'] > .05:                               # upper teeth hang from the top lip
            tt = 3.4 if p['tuck'] > .3 else 2.2 + 3.2 * p['teeth_top']
            poly([a for a, _ in span] + [(a[0], min(b[1], a[1] + tt) if not p['tuck'] > .3 else a[1] + tt) for a, b in span[::-1]], cols['teeth'], H)
        if p['teeth_bot'] > .05 and ob > 2:
            tb = 1.5 + 2.6 * p['teeth_bot']
            poly([b for _, b in span] + [(b[0], max(a[1] + 1, b[1] - tb)) for a, b in span[::-1]], mix(cols['teeth'], cols['inner'], .15), H)
        if p['tongue'] > .05 and ob > 3:                         # tongue: low in the mouth, up for L / TH
            sp = [(top[i], bot[i]) for i in range(6, N - 6)]
            h = (ot + ob) * (.25 + .55 * p['tongue'])
            poly([b for _, b in sp] + [(b[0], max(a[1] + 1.2, b[1] - h * (1 - ((b[0] / (hw * .6)) ** 2)) ** .5 if abs(b[0]) < hw * .6 else b[1]))
                                      for a, b in sp[::-1]], cols['tongue'], H)
    else:                                                       # closed: the line between the lips
        d.line([H(pt) for pt in top], fill=cols['line'], width=max(1, int(2 * SS * (1 + .5 * p['press']))), joint='curve')
    hl = [(x * .5, y + thl * .35) for x, y in bot[N // 2 - 3:N // 2 + 3]]   # a soft highlight on the lower lip
    if len(hl) > 2: d.line([H(pt) for pt in hl], fill=mix(cols['lip'], (255, 225, 215), .35), width=max(1, int(1.6 * SS)))


def mix(a, b, k): return tuple(int(a[i] + (b[i] - a[i]) * k) for i in range(3))
