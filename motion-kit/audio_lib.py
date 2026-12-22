"""Procedural synth library (copied from itsends-day-to-night/src/audio.py: sfx, place, pad). NumPy only."""
import numpy as np
SR = 48000
rng = np.random.default_rng(7)

def T(d): return np.arange(int(d * SR)) / SR
def env(d, a=.005, r=None, curve=6):
    t = T(d); e = np.minimum(1, t / max(a, 1e-4))
    return e * np.exp(-curve * t / d) if r is None else e * np.clip(1 - (t - (d - r)) / r, 0, 1)
def sine_sweep(f0, f1, d, shape=1.0):
    t = T(d); f = f0 + (f1 - f0) * (t / d) ** shape
    return np.sin(2 * np.pi * np.cumsum(f) / SR)
def noise(d): return rng.standard_normal(int(d * SR))
def lp(x, fc):
    """Windowed-sinc FIR low-pass."""
    n = 127; k = np.arange(n) - n // 2
    h = np.sinc(2 * fc / SR * k) * np.hamming(n); h /= h.sum()
    return np.convolve(x, h, 'same')
def hp(x, fc): return x - lp(x, fc)
def bp(x, lo, hi): return lp(hp(x, lo), hi)
def bell(f, d, partials=((1, 1), (2.76, .35), (5.4, .12))):
    t = T(d); return sum(a * np.sin(2 * np.pi * f * m * t) * np.exp(-t * (3 + m * 1.5)) for m, a in partials)
def nf(n): return 440 * 2 ** ((n - 69) / 12)

def sfx(name, g):
    if name == 'tick':   return g * .22 * (hp(noise(.012), 3500) * env(.012, .0005) + .5 * np.sin(2 * np.pi * 3100 * T(.012)) * env(.012))
    if name == 'flipclock':
        return g * .5 * np.r_[hp(noise(.01), 2000) * env(.01), np.zeros(int(.04 * SR)), (hp(noise(.02), 1200) + .6 * np.sin(2 * np.pi * 300 * T(.02))) * env(.02)]
    if name == 'click':  return g * .3 * (hp(noise(.008), 2500) * env(.008, .0005) + .4 * np.sin(2 * np.pi * 1800 * T(.008)) * env(.008))
    if name == 'error':
        t = T(.32); return g * .28 * np.sign(np.sin(2 * np.pi * 150 * t)) * np.r_[np.ones(int(.13 * SR)), np.zeros(int(.06 * SR)), np.ones(len(t) - int(.19 * SR))] * env(.32, .005, curve=1.5)
    if name == 'coin':   return g * .3 * np.r_[bell(nf(83), .09), bell(nf(88), .6)]
    if name == 'ding':   return g * .3 * bell(nf(91), .7)
    if name == 'flap':   return g * .4 * bp(noise(.06), 600, 4000) * env(.06, .003, curve=5)
    if name == 'rewind':
        d = 1.2; t = T(d); f = 900 - 650 * (t / d)
        warble = np.sin(2 * np.pi * np.cumsum(f * (1 + .08 * np.sin(2 * np.pi * 23 * t))) / SR)
        return g * .25 * (warble * .5 + bp(noise(d), 800, 6000) * .5) * np.sin(np.pi * t / d) ** .5
    if name == 'notif':  return g * .3 * np.r_[bell(nf(84), .12, ((1, 1), (2, .2))), bell(nf(91), .7, ((1, 1), (2, .2)))]
    if name == 'shipped':
        out = np.zeros(int(1.4 * SR))
        for k, n_ in enumerate((74, 78, 81, 86)):
            b = bell(nf(n_), 1.0) * .2; o = int(k * .07 * SR); out[o:o + len(b)] += b
        return g * out
    if name == 'key':    return g * .35 * (hp(noise(.012), 2500) * env(.012, .0005) + .4 * np.sin(2 * np.pi * 2600 * T(.012)) * env(.012))
    if name == 'tap':
        click = np.r_[hp(noise(.008), 3000), np.zeros(int(.052 * SR))][:int(.06 * SR)]
        return g * .6 * (np.sin(2 * np.pi * 190 * T(.06)) * env(.06, .002) + .25 * click)
    if name == 'blink':  return g * .35 * np.r_[np.sin(2 * np.pi * 1300 * T(.045)) * env(.045), np.zeros(int(.03 * SR)), sine_sweep(1500, 1900, .05) * env(.05)]
    if name == 'wiggle': t = T(.28); return g * .3 * np.sin(2 * np.pi * (330 + 60 * np.sin(2 * np.pi * 22 * t)) * t) * env(.28, .01, curve=4)
    if name == 'squeak': return g * .3 * sine_sweep(900, 1600, .13, .6) * env(.13, .01, curve=3)
    if name == 'boing':
        t = T(.6); f = 150 + 330 * (1 - np.exp(-t * 18)) + 40 * np.sin(2 * np.pi * 9 * t) * np.exp(-t * 4)
        return g * .55 * np.sin(2 * np.pi * np.cumsum(f) / SR) * env(.6, .005, curve=5)
    if name == 'boing_small':
        t = T(.35); f = 420 + 380 * (1 - np.exp(-t * 25)) + 50 * np.sin(2 * np.pi * 12 * t) * np.exp(-t * 6)
        return g * .4 * np.sin(2 * np.pi * np.cumsum(f) / SR) * env(.35, .004, curve=5)
    if name == 'swell':
        d = .58; t = T(d)
        return g * .45 * (bp(noise(d), 300, 3500) * (t / d) ** 2.5 + .6 * sine_sweep(70, 160, d) * (t / d) ** 2)
    if name in ('whoosh', 'whoosh_in', 'unwhoosh', 'whoosh_down', 'swoosh_up', 'zip'):
        d = {'whoosh': .4, 'whoosh_in': .35, 'unwhoosh': .5, 'whoosh_down': .35, 'swoosh_up': .45, 'zip': .95}[name]
        t = T(d); x = noise(d)
        lo, hi = (500, 5000) if name in ('swoosh_up', 'zip') else (250, 2500)
        y = .55 * bp(x, lo, hi) + .45 * bp(x, lo * 2, hi * 1.6) * (t / d)
        shape = np.sin(np.pi * np.clip(t / d, 0, 1)) ** (1.5 if name != 'unwhoosh' else .6)
        if name == 'unwhoosh': shape = np.exp(-t * 6)
        if name == 'zip': shape = np.sin(np.pi * t / d) * (.6 + .4 * np.sin(2 * np.pi * 7 * t))
        return g * .55 * y * shape
    if name == 'flutter':
        t = T(.16); return g * .35 * bp(noise(.16), 1200, 6000) * (.5 + .5 * np.sin(2 * np.pi * 34 * t)) * env(.16, .01, curve=4)
    if name == 'inhale':
        d = .32; t = T(d); return g * .4 * (bp(noise(d), 600, 3000) * (t / d) + .5 * sine_sweep(220, 520, d) * (t / d))
    if name == 'gulp':
        f0 = 380 * g; return .45 * (sine_sweep(f0 * 1.6, f0 * .7, .11, .5) * env(.11, .003, curve=4)) + .2 * np.r_[hp(noise(.006), 2000), np.zeros(int(.104 * SR))][:int(.11 * SR)]
    if name == 'sparkle':
        out = np.zeros(int(.9 * SR))
        for k in range(9):
            f = rng.uniform(2200, 5200); o = int(rng.uniform(0, .5) * SR); b = bell(f, .35) * .25
            out[o:o + len(b)] += b[:len(out) - o]
        return g * .5 * out
    if name == 'thud':
        return g * .7 * (np.sin(2 * np.pi * np.cumsum(90 * np.exp(-T(.18) * 6) + 50) / SR) * env(.18, .002, curve=5) + .15 * lp(noise(.18), 900) * env(.18, .001, curve=12))
    if name == 'shing':
        t = T(.7); return g * .32 * sum(a * np.sin(2 * np.pi * f * t) for f, a in ((2100, 1), (3370, .6), (5230, .35), (6800, .2))) * env(.7, .01, curve=5) * np.minimum(1, t / .08)
    if name == 'slash':
        d = .16; return g * .6 * (bp(noise(d), 1500, 9000) * env(d, .002, curve=7) + .3 * sine_sweep(2600, 500, d) * env(d, .002, curve=8))
    if name == 'flip':   return g * .4 * bp(noise(.07), 900, 5000) * env(.07, .004, curve=5)
    if name == 'boop':
        f = 380 + 500 * g; return .35 * (np.sin(2 * np.pi * f * T(.11)) + .2 * np.sin(4 * np.pi * f * T(.11))) * env(.11, .004, curve=5)
    if name == 'chime':
        notes = [74, 76, 78, 81, 83, 86]; return .26 * bell(nf(notes[int(g) % 6]), 1.0)
    if name == 'pluck':
        notes = [62, 66, 69, 71, 74, 78, 81]; return .3 * bell(nf(notes[int(g) % 7]), .7, ((1, 1), (2, .3), (3, .12)))
    if name == 'stamp':  return g * .8 * (np.sin(2 * np.pi * 75 * T(.22)) * env(.22, .002, curve=6) + .3 * lp(noise(.22), 1800) * env(.22, .001, curve=14))
    if name == 'clunk':
        t = T(.5); return g * .7 * ((np.sin(2 * np.pi * 105 * t) + .5 * np.sin(2 * np.pi * 237 * t) + .25 * np.sin(2 * np.pi * 391 * t)) * env(.5, .002, curve=7) + .3 * lp(noise(.5), 1200) * env(.5, .001, curve=18))
    if name == 'meh':
        t = T(.34); f = 300 - 90 * t / .34; return g * .3 * (np.sin(2 * np.pi * np.cumsum(f) / SR) + .3 * np.sin(4 * np.pi * np.cumsum(f) / SR)) * env(.34, .02, curve=2)
    if name == 'crack':  return g * .8 * (hp(noise(.35), 1200) * env(.35, .001, curve=14) + .7 * np.sin(2 * np.pi * np.cumsum(70 * np.exp(-T(.35) * 5) + 40) / SR) * env(.35, .002, curve=6))
    if name == 'pop':    return g * .4 * sine_sweep(900, 1500, .05) * env(.05, .002, curve=6)
    if name == 'snap':   return g * .45 * (np.r_[hp(noise(.006), 3000), np.zeros(int(.02 * SR)), hp(noise(.006), 3000)] * 1.0)[:int(.032 * SR)].copy() + g * .2 * np.r_[np.sin(2 * np.pi * 1800 * T(.032)) * env(.032)]
    if name == 'draw':   d = .55; t = T(d); return g * .3 * bp(noise(d), 2500, 7000) * (.6 + .4 * np.sin(2 * np.pi * 11 * t)) * np.sin(np.pi * t / d)
    if name == 'whee':
        d = 1.5; t = T(d); f = 380 + 700 * (t / d) ** 1.4 + 25 * np.sin(2 * np.pi * 6 * t)
        return g * .2 * np.sin(2 * np.pi * np.cumsum(f) / SR) * np.sin(np.pi * t / d) ** .7
    if name == 'land':   return g * .6 * (np.sin(2 * np.pi * np.cumsum(140 * np.exp(-T(.25) * 8) + 60) / SR) * env(.25, .002, curve=6))
    if name == 'final':
        d = 3.4; out = np.zeros(int(d * SR))
        for n_, a in ((50, .6), (62, .5), (66, .4), (69, .4), (74, .3), (76, .25), (81, .2)):
            out += a * np.sin(2 * np.pi * nf(n_) * T(d)) * np.exp(-T(d) * 1.1)
        out *= np.minimum(1, T(d) / .02)
        return g * .22 * out
    if name == 'shimmer':
        out = np.zeros(int(1.6 * SR))
        for k, n_ in enumerate((86, 90, 93, 98)):
            b = bell(nf(n_), 1.2) * .12; o = int(k * .09 * SR); out[o:o + len(b)] += b
        return g * out
    raise KeyError(name)

PAN = {'key': .15, 'thud': 0, 'chime': .25, 'pluck': .3, 'flutter': .4, 'click': -.2, 'sparkle': .35, 'tick': .45, 'ding': -.3}

def place(buf, x, at, pan=0.0):
    i = int(at * SR)
    if i >= len(buf) or len(x) == 0 or i < 0: return
    x = x[:len(buf) - i]
    l, r = np.sqrt((1 - pan) / 2), np.sqrt((1 + pan) / 2)
    buf[i:i + len(x), 0] += x * l; buf[i:i + len(x), 1] += x * r
def saw(f, d, nh=10):
    t = T(d); return sum(np.sin(2 * np.pi * f * k * t * (1 + .0015 * (k % 3 - 1))) / k for k in range(1, nh))

def pad(out, t0, t1, chord, vol, cutoff):
    d = t1 - t0 + .6
    x = sum(saw(nf(n), d, 7) * (.5 if n < 52 else .28) for n in chord)
    x = lp(x, cutoff) * np.minimum(1, T(d) / .4) * np.minimum(1, (d - T(d)) / .5)
    place(out, x * vol, t0, -.15); place(out, np.roll(x, 600) * vol, t0, .15)
