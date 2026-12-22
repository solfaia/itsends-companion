"""Film kit: easing/keyframes, type, shapes, sprites, backdrops.
Copied from itsends-day-to-night/src/engine.py (helpers only, no mascot); the itsends project is untouched.
The SocialAIA mark itself comes from smark.py.

The mascot is a 2.5D procedural character. Its silhouette and eye placement are
traced from the approved icon (assets/mascot-reference.png) by ray casting, so it
keeps the original shape while it can squash, stretch, inhale, sharpen and blink.
Shading is computed from a blurred-mask height field (soft clay/inflated look).
"""
from pathlib import Path
from functools import lru_cache
import math, os
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter, ImageChops

ROOT = Path(__file__).resolve().parent.parent
# ITSENDS_ASPECT=16x9 renders the native landscape cut (X, LinkedIn, YouTube); default is 9:16 portrait.
WIDE = os.environ.get('ITSENDS_MOTION_ASPECT') == '16x9'
W, H, FPS = (1920, 1080, 30) if WIDE else (1080, 1920, 30)

# Brand tokens (frontend/itsends/site.css) and the fictional sample brand.
INK = (13, 13, 13)
CREAM = (242, 233, 216)
GOLD = (244, 205, 140)
ORANGE = (232, 120, 17)          # SocialAIA accent #E87811
AMBER = (255, 170, 70)
MUTED = (168, 160, 148)
GREEN = (60, 190, 120)
AGENT = (90, 190, 255)           # agent blue (the agent avatars' glow)
CARD = (24, 22, 20)
LINE = (58, 52, 46)
BTN_A, BTN_B, BTN_INK = (255, 177, 92), (255, 143, 54), (32, 26, 19)
FERN = dict(sage=(156, 180, 143), terra=(217, 105, 63), paper=(244, 233, 214), ink=(31, 42, 36), moss=(86, 112, 78))

# ---------------------------------------------------------------- timing
def clamp(x, a=0.0, b=1.0): return a if x < a else b if x > b else x
def lerp(a, b, t):
    if isinstance(a, tuple): return tuple(lerp(x, y, t) for x, y in zip(a, b))
    return a + (b - a) * t
def lin(t): return clamp(t)
def smooth(t): t = clamp(t); return t * t * (3 - 2 * t)
def out3(t): t = clamp(t); return 1 - (1 - t) ** 3
def in3(t): t = clamp(t); return t ** 3
def inout(t): t = clamp(t); return 4 * t ** 3 if t < .5 else 1 - (-2 * t + 2) ** 3 / 2
def back(t, s=1.9): t = clamp(t) - 1; return 1 + (s + 1) * t ** 3 + s * t ** 2
def bounce(t):
    t = clamp(t); n, d = 7.5625, 2.75
    if t < 1 / d: return n * t * t
    if t < 2 / d: t -= 1.5 / d; return n * t * t + .75
    if t < 2.5 / d: t -= 2.25 / d; return n * t * t + .9375
    t -= 2.625 / d; return n * t * t + .984375
def spring(t, f=3.2, z=.32):
    """Damped spring step from 0 to 1 (t in seconds)."""
    if t <= 0: return 0.0
    w = 2 * math.pi * f
    return 1 - math.exp(-z * w * t) * math.cos(w * math.sqrt(1 - z * z) * t)
def wob(t, f=2.5, z=.25):
    """Damped oscillation starting at 1 (t in seconds) - for squash recovery."""
    if t <= 0: return 0.0
    w = 2 * math.pi * f
    return math.exp(-z * w * t) * math.cos(w * t)
def ramp(t, a, b, fn=smooth): return fn((t - a) / (b - a)) if b > a else float(t >= a)

def kf(t, keys):
    """Keyframes [(time, value, ease_into_this_key), ...]; ease defaults to inout."""
    if t <= keys[0][0]: return keys[0][1]
    for i in range(1, len(keys)):
        k = keys[i]
        if t <= k[0]:
            p = keys[i - 1]
            e = k[2] if len(k) > 2 else inout
            return lerp(p[1], k[1], e((t - p[0]) / (k[0] - p[0])))
    return keys[-1][1]

def catmull(points, times, t):
    """Smooth path through points reached at the given times (Catmull-Rom)."""
    if t <= times[0]: return points[0]
    if t >= times[-1]: return points[-1]
    i = max(k for k in range(len(times) - 1) if times[k] <= t)
    u = (t - times[i]) / (times[i + 1] - times[i])
    p0, p1, p2 = points[max(0, i - 1)], points[i], points[i + 1]
    p3 = points[min(len(points) - 1, i + 2)]
    return tuple(.5 * (2 * b + (-a + c) * u + (2 * a - 5 * b + 4 * c - d) * u * u + (-a + 3 * b - 3 * c + d) * u ** 3)
                 for a, b, c, d in zip(p0, p1, p2, p3))

# ---------------------------------------------------------------- type
FONT_DIR = Path('/System/Library/Fonts')
@lru_cache(None)
def font(kind,size):
    candidates=[os.environ.get('ITSENDS_MOTION_FONT'),'/System/Library/Fonts/SFNSRounded.ttf','/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf','C:/Windows/Fonts/arialbd.ttf']
    for candidate in candidates:
        if candidate and Path(candidate).is_file():
            f=ImageFont.truetype(candidate,max(6,int(size)))
            try: f.set_variation_by_name('Heavy' if 'heavy' in kind else 'Bold')
            except (AttributeError,ValueError,OSError):pass
            return f
    raise RuntimeError('No local caption font. Run film setup or configure a licensed font.')

SAFE = 0.045                 # keep text at least this fraction of the frame width away from the edges
FIT_LOG = []                 # (text, requested size, fitted size): QA reads this to flag lines that had to shrink a lot
CARDS = []                   # boxes (x0, y0, x1, y1) of cards drawn in the current frame: text inside a card fits the card
TEXT_LOG = []                # (text, (x0, y0, x1, y1)) of every line drawn in the current frame: QA checks the zones

# Platform safe zones (fractions of the height). Reels / TikTok / Shorts cover the top with the header and the bottom
# with the caption, username, music and buttons. Feature text lives between 'top' and 'content_bottom'; the dynamic
# captions (captions.py) own the band down to 'caption_bottom'; nothing that matters goes below 'ui'.
ZONES = dict(top=.06, content_bottom=.72, caption_bottom=.787, ui=.80) if WIDE else \
        dict(top=.095, content_bottom=.70, caption_bottom=.78, ui=.80)

def room(x, anchor, img_w):
    """Widest a line may be at x with this anchor, without leaving the safe frame."""
    m = img_w * SAFE; a = anchor[0]
    return max(10, (img_w - x - m) if a == 'l' else (x - m) if a == 'r' else 2 * min(x - m, img_w - x - m))

def fit(s, size, kind, maxw):
    """Shrink the font size until the line fits maxw (never grows)."""
    w = font(kind, size).getlength(s)
    if w <= maxw or size < 8: return size
    new = max(8, int(size * maxw / w))
    while new > 8 and font(kind, new).getlength(s) > maxw: new -= 1
    if new < size * .8: FIT_LOG.append((s, size, new))
    return new

def text(img, s, x, y, size, kind='demi', fill=CREAM, anchor='mm', alpha=1.0, track=0, maxw=None):
    """Draw a line; it automatically shrinks to fit maxw (default: the safe frame width at x)."""
    if alpha <= 0.003 or not s: return
    lim = room(x, anchor, img.width) if maxw is None else min(maxw, room(x, anchor, img.width))
    if maxw is None and CARDS:
        inside = [b for b in CARDS if b[0] <= x <= b[2] and b[1] <= y <= b[3]]
        if inside:
            x0, y0, x1, y1 = min(inside, key=lambda b: (b[2] - b[0]) * (b[3] - b[1])); pad = (x1 - x0) * .06; a = anchor[0]
            lim = min(lim, (x1 - x - pad) if a == 'l' else (x - x0 - pad) if a == 'r' else 2 * min(x - x0, x1 - x) - 2 * pad)
    if not track: size = fit(s, size, kind, max(10, lim))
    f = font(kind, size)
    if img.size == (W, H):                       # frame text only (sprites draw in their own coordinates)
        try:
            l_, t_, r_, b_ = f.getbbox(s, anchor=anchor); TEXT_LOG.append((s, (x + l_, y + t_, x + r_ + len(s) * track, y + b_)))
        except ValueError: pass
    col = tuple(fill[:3]) + (int(255 * clamp(alpha) * (fill[3] / 255 if len(fill) > 3 else 1)),)
    if alpha >= .999 and len(fill) == 3 and not track:
        ImageDraw.Draw(img).text((x, y), s, font=f, fill=col, anchor=anchor); return
    l, t, r, b = f.getbbox(s, anchor=anchor)
    pad = int(size * .5)
    tw = r - l + pad * 2 + (len(s) * track if track else 0)
    layer = Image.new('RGBA', (int(tw), int(b - t + pad * 2)), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    if track:
        cx = pad
        tot = sum(f.getlength(c) + track for c in s) - track
        ox = {'l': 0, 'm': -tot / 2, 'r': -tot}[anchor[0]]
        for c in s:
            d.text((cx, pad - t), c, font=f, fill=col, anchor='l' + anchor[1]); cx += f.getlength(c) + track
        _paste(img, layer, int(round(x + ox - pad)), int(round(y - pad)))
    else:
        d.text((pad - l, pad - t), s, font=f, fill=col, anchor=anchor)
        _paste(img, layer, int(round(x - pad + l)), int(round(y - pad + t)))

def text_w(s, size, kind='demi'): return font(kind, size).getlength(s)

def kinetic(img, s, x, y, size, t, kind='round', fill=CREAM, stagger=.05, dur=.45, rise=None, anchor='m', maxw=None):
    """Word-by-word spring reveal of one line; t is seconds since reveal start (can be <0). Shrinks to fit like text()."""
    if t <= 0: return
    lim = room(x, anchor, img.width) if maxw is None else min(maxw, room(x, anchor, img.width))
    size = fit(s, size, kind, lim)
    words = s.split(' ')
    f = font(kind, size)
    space = f.getlength(' ')
    widths = [f.getlength(w_) for w_ in words]
    total = sum(widths) + space * (len(words) - 1)
    cx = {'m': x - total / 2, 'l': x, 'r': x - total}[anchor]
    rise = size * .55 if rise is None else rise
    for i, w_ in enumerate(words):
        lt = t - i * stagger
        if lt > 0:
            p = spring(lt, 2.4, .5)
            a = clamp(lt / (dur * .6))
            text(img, w_, cx, y + (1 - p) * rise, size, kind, fill, anchor='ls', alpha=a, maxw=1e9)
        cx += widths[i] + space

# ---------------------------------------------------------------- shapes
def D(img):
    """Blending draw context (canvas is RGB; RGBA colours blend)."""
    return ImageDraw.Draw(img, 'RGBA') if img.mode == 'RGB' else ImageDraw.Draw(img)

def rrect(img, box, r, fill=None, outline=None, width=1, alpha=1.0, ss=1):
    x0, y0, x1, y1 = box
    if alpha >= .999:
        D(img).rounded_rectangle((x0, y0, x1, y1), r, fill=fill, outline=outline, width=width); return
    if alpha <= .003: return
    pad = width + 2
    layer = Image.new('RGBA', (int(x1 - x0 + pad * 2 + 1), int(y1 - y0 + pad * 2 + 1)), (0, 0, 0, 0))
    ImageDraw.Draw(layer).rounded_rectangle((pad, pad, pad + x1 - x0, pad + y1 - y0), r, fill=fill, outline=outline, width=width)
    fade(layer, alpha)
    _paste(img, layer, int(x0 - pad), int(y0 - pad))

def fade(layer, alpha):
    if alpha < .999:
        a = layer.getchannel('A').point(lambda v: int(v * clamp(alpha)))
        layer.putalpha(a)
    return layer

def blit(img, spr, x, y, scale=1.0, rot=0.0, alpha=1.0, sx=1.0, sy=1.0):
    """Paste sprite centred at (x, y) with scale / rotation (degrees, CCW) / opacity."""
    if alpha <= .003 or scale <= .002: return
    w, h = max(1, int(round(spr.width * scale * sx))), max(1, int(round(spr.height * scale * sy)))
    s = spr if (w, h) == spr.size else spr.resize((w, h), Image.Resampling.BICUBIC if scale > .5 else Image.Resampling.LANCZOS)
    if abs(rot) > .05: s = s.rotate(rot, Image.Resampling.BICUBIC, expand=True)
    if alpha < .999: s = fade(s.copy(), alpha)
    ox, oy = int(round(x - s.width / 2)), int(round(y - s.height / 2))
    if ox > W or oy > H or ox + s.width < 0 or oy + s.height < 0: return
    _paste(img, s, ox, oy)

def _paste(img, s, ox, oy):
    if img.mode == 'RGB':
        img.paste(s, (ox, oy), s); return
    # alpha_composite needs non-negative destination; crop the source instead.
    cx, cy = max(0, -ox), max(0, -oy)
    if cx or cy: s = s.crop((cx, cy, s.width, s.height)); ox += cx; oy += cy
    if ox + s.width > img.width or oy + s.height > img.height:
        s = s.crop((0, 0, min(s.width, img.width - ox), min(s.height, img.height - oy)))
    if s.width > 0 and s.height > 0: img.alpha_composite(s, (ox, oy))

def glow(img, x, y, r, col, alpha=.5):
    if alpha <= .01 or r < 2: return
    spr = _glow_sprite(col)
    blit(img, spr, x, y, scale=r / 64, alpha=alpha)

@lru_cache(None)
def _glow_sprite(col):
    s = 128
    yy, xx = np.mgrid[0:s, 0:s] - s / 2 + .5
    a = np.exp(-(xx ** 2 + yy ** 2) / (2 * 21 ** 2))
    arr = np.zeros((s, s, 4), np.uint8); arr[..., :3] = col; arr[..., 3] = (a * 255).astype(np.uint8)
    return Image.fromarray(arr, 'RGBA')

def touch(img, x, y, t):
    """Owner's finger: a soft press dot and expanding ripple (t seconds since press)."""
    if t < -.25 or t > .9: return
    a = clamp((t + .25) / .2) * (1 - clamp((t - .45) / .45))
    r = 34 * (1 - .18 * math.sin(clamp((t + .05) / .2) * math.pi))
    rrect(img, (x - r, y - r, x + r, y + r), r, fill=CREAM + (int(140 * a),))
    if t > 0:
        rr = 34 + 120 * out3(t / .7)
        rrect(img, (x - rr, y - rr, x + rr, y + rr), rr, outline=CREAM + (int(200 * (1 - clamp(t / .7))),), width=4)

def particles(img, cx, cy, t, n=14, spread=260, cols=(GOLD,), seed=1, size=7, life=1.0, r0=0):
    if t <= 0 or t > life: return
    rng = np.random.default_rng(seed)
    for i in range(n):
        a = rng.uniform(0, 2 * math.pi); sp = rng.uniform(.4, 1)
        d = r0 + spread * sp * out3(t / life)
        x, y = cx + math.cos(a) * d, cy + math.sin(a) * d + 80 * (t / life) ** 2
        r = size * (1 - t / life) * rng.uniform(.6, 1.2)
        if r > .5:
            c = cols[i % len(cols)]
            D(img).ellipse((x - r, y - r, x + r, y + r), fill=tuple(c) + (230,))

def sparkle(img, x, y, r, alpha=1.0, col=CREAM):
    if r < 1 or alpha <= 0: return
    d = D(img); c = col + (int(255 * alpha),)
    d.polygon([(x, y - r), (x + r * .22, y - r * .22), (x + r, y), (x + r * .22, y + r * .22),
               (x, y + r), (x - r * .22, y + r * .22), (x - r, y), (x - r * .22, y - r * .22)], fill=c)

# ---------------------------------------------------------------- backgrounds
_yy, _xx = np.mgrid[0:H, 0:W].astype(np.float32)
@lru_cache(None)
def backdrop(name='warm'):
    """Warm ink with light pools; 'duo' adds an agent-blue pool on the right."""
    pools = {
        'warm':  [((W * .5, H * .42), (W * .8, H * .45), (34, 16, 4))],
        'duo':   [((W * .1, H * .45), (W * .7, H * .5), (38, 16, 2)), ((W * .95, H * .55), (W * .7, H * .5), (2, 14, 30))],
        'agent': [((W * .5, H * .5), (W * .8, H * .5), (2, 12, 26))],
        'hero':  [((W * .5, H * .45), (W * .85, H * .4), (46, 22, 6)), ((W * .5, H * 1.05), (W, H * .45), (6, 12, 24))],
    }[name]
    base = np.zeros((H, W, 3), np.float32) + np.array(INK, np.float32)
    for (cx, cy), (rx, ry), col in pools:
        g = np.exp(-(((_xx - cx) / rx) ** 2 + ((_yy - cy) / ry) ** 2))
        base += g[..., None] * np.array(col, np.float32)
    grid = ((np.mod(_xx, 36) < 2) & (np.mod(_yy, 36) < 2)).astype(np.float32)
    vign = np.exp(-(((_xx - W / 2) / (W * .55)) ** 2 + ((_yy - H / 2) / (H * .5)) ** 2))
    base += grid[..., None] * vign[..., None] * np.array([9, 8, 6], np.float32)
    return Image.fromarray(np.clip(base, 0, 255).astype(np.uint8), 'RGB')

_GRAIN = [np.random.default_rng(i).normal(0, 2.0, (H // 2, W // 2)).astype(np.float32) for i in range(4)]
def finish(img, frame):
    """Film grain + RGB conversion."""
    arr = np.asarray(img, np.float32)
    g = _GRAIN[frame % 4]
    arr += np.repeat(np.repeat(g, 2, 0), 2, 1)[..., None]
    return np.clip(arr, 0, 255).astype(np.uint8)

def hblur(img, amount):
    """Horizontal smear for whip pans (amount in px)."""
    if amount < 2: return img
    arr = np.asarray(img, np.float32); acc = np.zeros_like(arr); n = 9
    for i in range(n):
        acc += np.roll(arr, int((i / (n - 1) - .5) * amount), axis=1)
    return Image.fromarray((acc / n).astype(np.uint8), img.mode)

def vblur(img, amount):
    if amount < 2: return img
    arr = np.asarray(img, np.float32); acc = np.zeros_like(arr); n = 9
    for i in range(n):
        acc += np.roll(arr, int((i / (n - 1) - .5) * amount), axis=0)
    return Image.fromarray((acc / n).astype(np.uint8), img.mode)
