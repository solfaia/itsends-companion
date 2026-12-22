"""Reusable film sets with named camera angles (code-drawn, flat 2.5D like the cast).

Each set is painted once in "set units" (a 3840 x 3840 square, so both 9:16 and 16:9 frames fit),
stored at PS x resolution, and filmed through named cameras: (centre x, centre y, zoom, background blur).
zoom = frame pixels per set unit, so 0.5 shows a 1920-unit-wide slice in a 1080-wide portrait frame.

Sets
  office  a home office in the evening: dusk window with a skyline, a wall of sticky notes
          (clutter 0..1 removes them as his week gets sorted), shelf, desk lamp, laptop and mug in front.
  lounge  a bright living room in the afternoon: big daylight window, plant, framed print,
          neat shelf, sage sofa behind her.
Cameras (both sets): wide, medium, close, side (character on the left third), over (high, looking down).

shoot(img, set, cam, t_push, who_fn, clutter): paints the set through the camera, calls
who_fn(img, x, y, scale) to draw the character at its seat, then the foreground.
"""
import math
from functools import lru_cache
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from kit import W, H, lerp, smooth, clamp

U = 3840              # set units (square)
PS = 0.6              # stored resolution per unit
CX = U / 2

SEATS = {             # neck base of the seated character, and the character scale in set units
    'office': ((CX, 2620), 2.3),
    'lounge': ((CX, 2600), 2.3),
}
CAMS = {
    'office': {'wide': (CX, 2110, .56, 0), 'medium': (CX, 2330, .82, 3), 'close': (CX, 2330, 1.28, 7),
               'side': (CX + 300, 2380, 1.0, 4), 'over': (CX, 2160, .7, 2)},
    'lounge': {'wide': (CX, 2110, .56, 0), 'medium': (CX, 2330, .82, 3), 'close': (CX, 2330, 1.28, 7),
               'side': (CX - 300, 2380, 1.0, 4), 'over': (CX, 2160, .7, 2)},
}

def _P(v): return v * PS
def _box(x0, y0, x1, y1): return (_P(x0), _P(y0), _P(x1), _P(y1))

def _vgrad(w, h, top, bot):
    g = np.linspace(0, 1, h)[:, None, None]
    a = np.array(top, np.float32)[None, None, :] * (1 - g) + np.array(bot, np.float32)[None, None, :] * g
    return Image.fromarray(np.repeat(a, w, 1).astype(np.uint8), 'RGB')

def _glow(img, x, y, r, col, a):
    s = int(r * 2)
    g = np.linspace(-1, 1, s)
    m = np.clip(1 - (g[None, :] ** 2 + g[:, None] ** 2), 0, 1) ** 2 * a * 255
    lay = Image.new('RGB', (s, s), col)
    img.paste(lay, (int(x - r), int(y - r)), Image.fromarray(m.astype(np.uint8), 'L'))

def _note(d, x, y, w, ang, col, rng):
    c, s = math.cos(ang), math.sin(ang)
    pts = [(-w / 2, -w / 2), (w / 2, -w / 2), (w / 2, w / 2), (-w / 2, w / 2)]
    d.polygon([(_P(x + px * c - py * s), _P(y + px * s + py * c)) for px, py in pts], fill=col)
    ink = tuple(int(v * .55) for v in col)
    for k in range(3):
        yy = -w * .28 + k * w * .2
        L = w * rng.uniform(.4, .7)
        a0, a1 = (-w * .32, yy), (-w * .32 + L, yy)
        d.line([(_P(x + a0[0] * c - a0[1] * s), _P(y + a0[0] * s + a0[1] * c)),
                (_P(x + a1[0] * c - a1[1] * s), _P(y + a1[0] * s + a1[1] * c))], fill=ink, width=max(2, int(_P(9))))

@lru_cache(4)
def office(clutter=1.0):
    n = int(U * PS)
    im = _vgrad(n, n, (62, 50, 42), (38, 31, 27)); d = ImageDraw.Draw(im)
    # window with a dusk sky and a skyline
    wx0, wy0, wx1, wy1 = CX - 1180, 760, CX - 300, 1820
    sky = _vgrad(int(_P(wx1 - wx0)), int(_P(wy1 - wy0)), (64, 58, 112), (232, 138, 92))
    im.paste(sky, (int(_P(wx0)), int(_P(wy0))))
    rng = np.random.default_rng(4)
    x = wx0
    while x < wx1:
        bw = rng.uniform(70, 160); bh = rng.uniform(120, 420)
        d.rectangle(_box(x, wy1 - bh, min(wx1, x + bw), wy1), fill=(36, 32, 52))
        for _ in range(int(bh / 60)):
            lx, ly = rng.uniform(x + 10, x + bw - 20), rng.uniform(wy1 - bh + 20, wy1 - 20)
            if lx < wx1 - 20: d.rectangle(_box(lx, ly, lx + 14, ly + 18), fill=(250, 210, 140))
        x += bw + rng.uniform(4, 30)
    for k in (0, 1):
        d.rectangle(_box(wx0 + (wx1 - wx0) * (k + 1) / 3 - 10, wy0, wx0 + (wx1 - wx0) * (k + 1) / 3 + 10, wy1), fill=(52, 42, 36))
    d.rectangle(_box(wx0, (wy0 + wy1) / 2 - 10, wx1, (wy0 + wy1) / 2 + 10), fill=(52, 42, 36))
    d.rectangle(_box(wx0 - 30, wy0 - 30, wx1 + 30, wy0), fill=(70, 56, 46))
    d.rectangle(_box(wx0 - 50, wy1, wx1 + 50, wy1 + 40), fill=(84, 66, 52))
    # shelf with books and a plant
    sx0, sy = CX + 380, 1320
    d.rectangle(_box(sx0, sy, sx0 + 900, sy + 34), fill=(96, 70, 50))
    x = sx0 + 40
    for col, bw, bh in [((190, 90, 60), 54, 230), ((70, 96, 120), 44, 260), ((220, 180, 110), 60, 200), ((90, 120, 90), 40, 240),
                        ((150, 70, 80), 52, 210), ((200, 200, 190), 46, 250)]:
        d.rectangle(_box(x, sy - bh, x + bw, sy), fill=col); x += bw + 8
    d.polygon([(_P(x + 120), _P(sy)), (_P(x + 220), _P(sy)), (_P(x + 200), _P(sy - 120)), (_P(x + 140), _P(sy - 120))], fill=(170, 100, 70))
    for a in range(-60, 61, 30):
        r = math.radians(a - 90)
        d.ellipse(_box(x + 170 + 150 * math.cos(r) - 50, sy - 120 + 150 * math.sin(r) - 30, x + 170 + 150 * math.cos(r) + 50, sy - 120 + 150 * math.sin(r) + 30), fill=(78, 120, 76))
    # the wall of sticky notes (the overwhelming list)
    rng = np.random.default_rng(9)
    cols = [(246, 214, 110), (244, 162, 92), (238, 150, 170), (160, 216, 180), (246, 226, 150)]
    spots = []
    while len(spots) < 54:
        p = (rng.uniform(CX - 1500, CX + 1500), rng.uniform(1500, 2900))
        if wx0 - 60 < p[0] < wx1 + 60 and p[1] < wy1 + 80: continue
        if sx0 - 60 < p[0] and p[1] < sy + 120: continue
        spots.append(p)
    keep = int(len(spots) * clamp(clutter))
    for (x, y) in spots[:keep]:
        _note(d, x, y, rng.uniform(150, 200), rng.uniform(-.25, .25), cols[rng.integers(len(cols))], rng)
    # warm lamp light
    _glow(im, _P(CX + 1250), _P(2650), _P(900), (255, 190, 120), .35)
    return im

@lru_cache(2)
def office_fg():
    n = int(U * PS)
    im = Image.new('RGBA', (n, n), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    d.rectangle(_box(0, 3180, U, U), fill=(112, 74, 50, 255))
    d.rectangle(_box(0, 3180, U, 3210), fill=(150, 104, 72, 255))
    d.rounded_rectangle(_box(CX - 420, 2820, CX + 420, 3200), radius=_P(30), fill=(150, 152, 158, 255))   # laptop lid (back)
    d.rounded_rectangle(_box(CX - 420, 2820, CX + 420, 2850), radius=_P(14), fill=(176, 178, 184, 255))
    d.ellipse(_box(CX - 34, 2990, CX + 34, 3058), fill=(196, 198, 204, 255))
    d.rounded_rectangle(_box(CX - 900, 2980, CX - 720, 3200), radius=_P(26), fill=(222, 120, 70, 255))   # mug
    d.arc(_box(CX - 760, 3030, CX - 640, 3140), -80, 80, fill=(222, 120, 70, 255), width=int(_P(22)))
    for k in range(4):                                                                              # loose papers
        d.polygon([(_P(CX + 620 + k * 14), _P(3200 - k * 10)), (_P(CX + 1120 + k * 8), _P(3170 - k * 12)), (_P(CX + 1140), _P(3196)), (_P(CX + 630), _P(3214))],
                  fill=(236, 230, 214, 255))
    d.polygon([(_P(CX + 1080), _P(3180)), (_P(CX + 1240), _P(3180)), (_P(CX + 1200), _P(2860)), (_P(CX + 1150), _P(2860))], fill=(60, 52, 46, 255))   # lamp
    d.polygon([(_P(CX + 1000), _P(2880)), (_P(CX + 1340), _P(2880)), (_P(CX + 1260), _P(2700)), (_P(CX + 1080), _P(2700))], fill=(232, 120, 17, 255))
    return im

@lru_cache(2)
def lounge(_=0):
    n = int(U * PS)
    im = _vgrad(n, n, (222, 206, 184), (200, 182, 160)); d = ImageDraw.Draw(im)
    wx0, wy0, wx1, wy1 = CX + 260, 640, CX + 1260, 2240
    sky = _vgrad(int(_P(wx1 - wx0)), int(_P(wy1 - wy0)), (170, 206, 232), (244, 232, 206))
    im.paste(sky, (int(_P(wx0)), int(_P(wy0))))
    d.ellipse(_box(wx0 + 520, wy0 + 260, wx0 + 760, wy0 + 500), fill=(255, 244, 214))
    d.polygon([(_P(wx0), _P(wy1)), (_P(wx0), _P(wy1 - 360)), (_P(wx0 + 300), _P(wy1 - 520)), (_P(wx0 + 620), _P(wy1 - 380)), (_P(wx1), _P(wy1 - 560)), (_P(wx1), _P(wy1))], fill=(150, 184, 150))
    for k in (1,):
        d.rectangle(_box(wx0 + (wx1 - wx0) / 2 - 12, wy0, wx0 + (wx1 - wx0) / 2 + 12, wy1), fill=(240, 232, 220))
    d.rectangle(_box(wx0 - 30, wy0 - 30, wx1 + 30, wy0), fill=(240, 232, 220))
    d.rectangle(_box(wx0 - 40, wy1, wx1 + 40, wy1 + 40), fill=(240, 232, 220))
    d.rectangle(_box(wx1 - 60, wy0 - 60, wx1 + 160, wy1 + 300), fill=(246, 238, 226))      # sheer curtain
    # framed print: an orange sun over a hill
    fx0, fy0, fx1, fy1 = CX - 1300, 900, CX - 640, 1560
    d.rectangle(_box(fx0 - 26, fy0 - 26, fx1 + 26, fy1 + 26), fill=(60, 48, 40))
    d.rectangle(_box(fx0, fy0, fx1, fy1), fill=(244, 234, 216))
    d.ellipse(_box(fx0 + 180, fy0 + 140, fx0 + 480, fy0 + 440), fill=(232, 120, 17))
    d.polygon([(_P(fx0), _P(fy1)), (_P(fx0), _P(fy0 + 430)), (_P(fx0 + 330), _P(fy0 + 360)), (_P(fx1), _P(fy0 + 470)), (_P(fx1), _P(fy1))], fill=(74, 96, 80))
    # neat shelf
    sy = 1900
    d.rectangle(_box(CX - 1400, sy, CX - 520, sy + 30), fill=(170, 130, 96))
    x = CX - 1340
    for col, bw, bh in [((232, 120, 17), 50, 210), ((246, 234, 214), 46, 230), ((92, 112, 96), 54, 200)]:
        d.rectangle(_box(x, sy - bh, x + bw, sy), fill=col); x += bw + 10
    d.ellipse(_box(CX - 980, sy - 170, CX - 820, sy - 10), fill=(240, 236, 228))
    d.polygon([(_P(CX - 740), _P(sy)), (_P(CX - 600), _P(sy)), (_P(CX - 620), _P(sy - 110)), (_P(CX - 720), _P(sy - 110))], fill=(214, 200, 180))
    # tall plant on the left
    d.polygon([(_P(CX - 1660), _P(3000)), (_P(CX - 1380), _P(3000)), (_P(CX - 1420), _P(2660)), (_P(CX - 1620), _P(2660))], fill=(200, 110, 70))
    rng = np.random.default_rng(2)
    for k in range(16):
        a = math.radians(-150 + k * 8 + rng.uniform(-4, 4)); L = rng.uniform(420, 900)
        x1, y1 = CX - 1520 + L * math.cos(a), 2660 + L * math.sin(a)
        d.line(_box(CX - 1520, 2660, x1, y1)[:2] + _box(CX - 1520, 2660, x1, y1)[2:], fill=(70, 110, 70), width=int(_P(12)))
        d.ellipse(_box(x1 - 110, y1 - 60, x1 + 110, y1 + 60), fill=(86, 136, 84) if k % 2 else (70, 118, 72))
    # sofa back
    d.rounded_rectangle(_box(CX - 1500, 2560, CX + 1500, 3900), radius=_P(160), fill=(136, 154, 130))
    for s in (-1, 1):
        d.rounded_rectangle(_box(CX + s * 700 - 560, 2660, CX + s * 700 + 560, 3300), radius=_P(120), fill=(150, 168, 142))
    d.rounded_rectangle(_box(CX + 760, 2780, CX + 1240, 3200), radius=_P(90), fill=(232, 120, 17))        # orange cushion
    _glow(im, _P(CX + 900), _P(1500), _P(1200), (255, 246, 220), .35)
    return im

@lru_cache(2)
def lounge_fg():
    n = int(U * PS)
    im = Image.new('RGBA', (n, n), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    d.rounded_rectangle(_box(-200, 3300, U + 200, U + 300), radius=_P(40), fill=(176, 132, 96, 255))     # coffee table
    d.rectangle(_box(-200, 3300, U + 200, 3336), fill=(204, 160, 120, 255))
    d.rounded_rectangle(_box(CX - 1000, 3150, CX - 820, 3330), radius=_P(26), fill=(246, 240, 230, 255))   # mug
    d.arc(_box(CX - 860, 3190, CX - 740, 3290), -80, 80, fill=(246, 240, 230, 255), width=int(_P(20)))
    d.polygon([(_P(CX + 560), _P(3330)), (_P(CX + 1160), _P(3330)), (_P(CX + 1120), _P(3270)), (_P(CX + 600), _P(3270))], fill=(232, 120, 17, 255))   # notebook
    d.rounded_rectangle(_box(CX + 640, 3240, CX + 980, 3276), radius=_P(10), fill=(40, 40, 44, 255))                 # phone
    return im

SET_FN = {'office': office, 'lounge': lounge}
FG_FN = {'office': office_fg, 'lounge': lounge_fg}

@lru_cache(8)
def _blurred(name, clutter, blur, props=()):
    im = SET_FN[name](clutter) if name == 'office' else SET_FN[name]()
    if props:im=story_props(im,props)
    return im.filter(ImageFilter.GaussianBlur(blur * PS * 2)) if blur else im

def camera(name, cam, push=0.0, pan=(0, 0)):
    cx, cy, z, blur = CAMS[name][cam]
    z = z * (1 + .06 * push)
    return cx + pan[0], cy + pan[1], z, blur

def shoot(img, name, cam, push=0.0, who=None, clutter=1.0, pan=(0, 0), box=None, props=()):
    """Film the set into img (or into box=(x0, y0, x1, y1) of img, e.g. a split screen)."""
    bx0, by0, bx1, by1 = box or (0, 0, W, H)
    fw, fh = bx1 - bx0, by1 - by0
    cx, cy, z, blur = camera(name, cam, push, pan)
    cl = round(clutter * 4) / 4
    plate = _blurred(name, cl, blur, props)
    hw, hh = fw / 2 / z, fh / 2 / z
    ext = (_P(cx - hw), _P(cy - hh), _P(cx + hw), _P(cy + hh))
    frame = plate.transform((fw, fh), Image.Transform.EXTENT, ext, Image.Resampling.BILINEAR)
    if who:
        (nx, ny), cs = SEATS[name]
        who(frame, (nx - cx) * z + fw / 2, (ny - cy) * z + fh / 2, cs * z)
    if name in FG_FN:
        fg = FG_FN[name]().transform((fw, fh), Image.Transform.EXTENT, ext, Image.Resampling.BILINEAR)
        frame.paste(fg, (0, 0), fg)
    img.paste(frame, (bx0, by0))



# New presets share the physical camera/seat contract, with their own art/props.
ALIASES={'home-office':'office','living-room':'lounge'}
_original_shoot=shoot


@lru_cache(16)
def custom_plate(name,accent):
    n=int(U*PS);palette={'studio':((45,51,48),(22,31,28)),'cafe':((112,85,61),(56,53,40)),'workshop':((86,89,74),(37,48,42)),'kitchen':((221,216,191),(122,142,119)),'outdoors':((157,193,199),(70,114,79))}
    top,bot=palette[name];plate=_vgrad(n,n,top,bot);d=ImageDraw.Draw(plate)
    if name=='outdoors':
        d.ellipse(_box(330,460,740,870),fill=(242,216,149))
        for xx in (400,1100,2800,3450):
            d.rectangle(_box(xx,1200,xx+60,2900),fill=(69,74,47));d.ellipse(_box(xx-320,700,xx+400,1900),fill=(68,108,71))
        d.rectangle(_box(0,2860,U,U),fill=bot)
    else:
        d.rounded_rectangle(_box(330,680,1600,1920),radius=_P(28),fill=tuple(min(255,c+30) for c in top),outline=accent,width=7)
        d.rectangle(_box(380,730,1550,1860),fill=(118,145,135) if name!='studio' else (31,51,45))
        for xx in (800,1190):d.line([(_P(xx),_P(730)),(_P(xx),_P(1860))],fill=accent,width=9)
        for yy in (1080,1570):
            d.rectangle(_box(2250,yy,3510,yy+42),fill=accent)
            for j in range(5):d.rectangle(_box(2320+j*180,yy-200,2410+j*180,yy-10),fill=tuple(int(c*(.7+j*.03)) for c in accent))
        d.rectangle(_box(0,2900,U,U),fill=bot)
        if name=='workshop':
            d.rectangle(_box(2210,600,3510,1700),fill=(76,73,54))
            for j in range(7):d.line([(_P(2290+j*170),_P(810)),(_P(2330+j*170),_P(1200))],fill=(181,185,168),width=16)
        if name=='cafe':
            for xx in (700,2800):d.line([(_P(xx),0),(_P(xx),_P(800))],fill=(35,40,30),width=8);d.ellipse(_box(xx-160,720,xx+160,860),fill=(220,177,91))
        if name=='kitchen':
            for xx in (2200,2700,3200):d.rounded_rectangle(_box(xx,1850,xx+460,2500),radius=10,fill=(173,187,153),outline=accent,width=4)
    return plate


def shoot_spec(img,spec,cam='medium',push=0,who=None,clutter=1):
    name=ALIASES.get(spec['preset'],spec['preset'])
    props=tuple((p['kind'],int(p.get('amount',1))) for p in spec.get('props',[]))
    if name in ('office','lounge'):return _original_shoot(img,name,cam,push,who,clutter,props=props)
    accent=tuple(int(spec.get('accent','#C89054')[i:i+2],16) for i in (1,3,5));plate=custom_plate(name,accent)
    if props:plate=story_props(plate,props)
    W,H=img.size;cx,cy,z,blur=CAMS['office'][cam];z*=1+.06*push
    ext=(_P(cx-W/2/z),_P(cy-H/2/z),_P(cx+W/2/z),_P(cy+H/2/z))
    frame=plate.transform((W,H),Image.Transform.EXTENT,ext,Image.Resampling.BILINEAR)
    if blur:frame=frame.filter(ImageFilter.GaussianBlur(blur))
    if who:who(frame,(CX-cx)*z+W/2,(2620-cy)*z+H/2,2.3*z)
    if cam!='close':
        d=ImageDraw.Draw(frame);d.rectangle((0,H*.86,W,H),fill=tuple(int(c*.55) for c in accent));d.ellipse((W*.74,H*.81,W*.84,H*.88),fill=(210,193,161))
    img.paste(frame)


def story_props(plate,props):
    """Physical background props share all camera transforms; no screen-space stickers."""
    plate=plate.copy();d=ImageDraw.Draw(plate)
    for index,(kind,amount) in enumerate(props):
        for j in range(amount):
            x=520+((index*613+j*179)%2850);y=2040+(j%3)*125
            if kind=='notes':d.rectangle(_box(x,y,x+125,y+145),fill=(222,187,106));d.line(_box(x+20,y+42,x+90,y+42),fill=(85,78,55),width=3)
            elif kind=='notebook':d.rounded_rectangle(_box(x,y,x+210,y+95),radius=7,fill=(168,91,59));d.line(_box(x+30,y,x+30,y+95),fill=(235,214,163),width=3)
            elif kind=='mug':
                d.rounded_rectangle(_box(x,y,x+105,y+125),radius=9,fill=(227,218,192));d.arc(_box(x+75,y+20,x+145,y+95),-90,90,fill=(227,218,192),width=10)
            elif kind=='plant':
                d.polygon([(_P(x),_P(y+110)),(_P(x+120),_P(y+110)),(_P(x+100),_P(y+220)),(_P(x+20),_P(y+220))],fill=(175,103,70))
                for side in (-1,1):d.ellipse(_box(x+side*45,y-90,x+side*45+90,y+100),fill=(80,126,75))
            elif kind=='lamp':
                d.rectangle(_box(x+46,y-100,x+58,y+140),fill=(179,159,105));d.polygon([(_P(x-40),_P(y-30)),(_P(x+145),_P(y-30)),(_P(x+105),_P(y-150)),(_P(x),_P(y-150))],fill=(239,210,145))
            elif kind=='tools':
                d.line(_box(x,y-80,x+80,y+110),fill=(163,173,164),width=12);d.rectangle(_box(x-20,y-100,x+70,y-50),fill=(199,188,141))
    return plate
