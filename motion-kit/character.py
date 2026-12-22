"""Parametric character rig.

It has real hands (hands.py: palm, fingers, thumb, shaped per pose) and the shared
expressive eyes/brows (face.py: wide, squint, eye_smile, droop, brow_sad, brow_tilt, partial blinks),
plus mouth_o (round mouth for surprise).

A stylised, front-facing, code-drawn character.

Drawn from a face reference sheet, with the person's permission: curly black
hair with a skin fade, full dark beard, thick brows, brown eyes. Everything is a
polygon in local units (origin = base of the neck, y down), so the head can tilt
and the arms can pose. Rendered at 2x and downsampled for smooth edges.
"""
import math
from functools import lru_cache
import numpy as np
from PIL import Image, ImageDraw
from hands import draw_hand
import face as facekit
import mouthkit

SKIN = (226, 182, 147)
SKIN_SH = (200, 150, 118)
SKIN_HI = (240, 204, 172)
LIP = (204, 134, 120)
HAIR = (46, 32, 24)
HAIR_HI = (96, 68, 50)
BEARD = (62, 43, 31)
BEARD_HI = (112, 82, 60)
BROW = (42, 30, 22)
IRIS = (88, 52, 30)
EYE_W = (246, 238, 228)
TEE = (52, 71, 61)
TEE_SH = (40, 55, 47)
TEE_HI = (66, 88, 76)

SS = 2                     # supersampling
LW, LH = 820, 900          # layer size in local units
OX, OY = 410, 560          # neck base position inside the layer

def ell(cx, cy, rx, ry, n=48, a0=0, a1=360):
    return [(cx + rx * math.cos(math.radians(a)), cy + ry * math.sin(math.radians(a)))
            for a in np.linspace(a0, a1, n)]

def lerp(a, b, t): return a + (b - a) * t
def mix(c1, c2, t): return tuple(int(lerp(a, b, t)) for a, b in zip(c1, c2))

# ---------------------------------------------------------------- poses
# Elbow and hand targets for the screen-right arm (left arm mirrors x).
POSES = {
    'type':      dict(r=((205, 235), (118, 330)), l=((205, 235), (118, 330)), front=True),
    'talk':      dict(r=((222, 215), (196, 95)), l=((205, 235), (118, 330)), front=True),
    'headhands': dict(r=((172, 200), (124, -150)), l=((172, 200), (124, -150)), front=True, over=True),
    'prop':      dict(r=((122, 250), (62, -78)), l=((205, 235), (118, 330)), front=True, over=True),
    'stretch':   dict(r=((205, -120), (128, -385)), l=((205, -120), (128, -385)), front=False),
    'cheer':     dict(r=((238, -60), (268, -262)), l=((238, -60), (268, -262)), front=True),
    'leanback':  dict(r=((262, -168), (66, -262)), l=((262, -168), (66, -262)), front=False),
    'phone':     dict(r=((196, 215), (48, 95)), l=((196, 215), (48, 95)), front=True),
    'point':     dict(r=((232, 160), (300, 40)), l=((205, 235), (118, 330)), front=True),
    'talk2':     dict(r=((222, 215), (196, 95)), l=((222, 215), (186, 110)), front=True),
    'shrug':     dict(r=((246, 190), (276, 90)), l=((246, 190), (276, 90)), front=True),
    'wave':      dict(r=((250, 60), (262, -150)), l=((205, 235), (118, 330)), front=True),
}

HAND_SHAPES = {   # pose -> (screen-right hand, screen-left hand, thumb)
    'type': ('relaxed', 'relaxed', 'in'), 'talk': ('open', 'relaxed', 'in'), 'talk2': ('open', 'open', 'in'),
    'headhands': ('open', 'open', 'out'), 'prop': ('fist', 'relaxed', 'in'), 'stretch': ('open', 'open', 'out'),
    'cheer': ('fist', 'fist', 'out'), 'leanback': ('open', 'open', 'out'), 'phone': ('grip', 'grip', 'in'),
    'point': ('point', 'relaxed', 'in'), 'shrug': ('palm', 'palm', 'out'), 'wave': ('palm', 'relaxed', 'out'),
}

def hand_shape(pose, side, override=None):
    r, l, th = HAND_SHAPES.get(pose, ('relaxed', 'relaxed', 'in'))
    if override: r, l = override if isinstance(override, tuple) else (override, override)
    return (r if side == 'r' else l), th

def blend_pose(a, b, t):
    pa, pb = POSES[a], POSES[b]
    out = {}
    for side in 'rl':
        (e1, h1), (e2, h2) = pa[side], pb[side]
        out[side] = ((lerp(e1[0], e2[0], t), lerp(e1[1], e2[1], t)), (lerp(h1[0], h2[0], t), lerp(h1[1], h2[1], t)))
    out['front'] = pb['front'] if t > .5 else pa['front']
    out['over'] = (pb if t > .5 else pa).get('over', False)
    return out

# ---------------------------------------------------------------- drawing
def character(img, x, y, scale=1.0, pose='type', pose_to=None, pose_t=0.0, tilt=0.0, head_dx=0.0, head_dy=0.0,
          look=(0.0, 0.0), brow=0.0, lid=0.0, smile=0.0, mouth=0.0, bags=0.0, blink=0.0, shoulder_dy=0.0,
          phone=False, wobble_r=None, alpha=1.0, beard=None, hair=None, hands=None,
          brow_sad=0.0, brow_tilt=0.0, wide=0.0, squint=0.0, eye_smile=0.0, droop=0.0, mouth_o=0.0, vis=None, spec=None):
    """Draw the character with the neck base at screen (x, y).

    brow: -1 focused/frown .. +1 raised/worried; lid: 0 open .. 1 closed; smile: -1 .. 1;
    mouth: 0 closed .. 1 open (talking/yawning); bags: tiredness; look: eye direction (-1..1).
    wobble_r / wobble_l: optional (dx, dy) hand offsets for gestures.
    beard: a BEARDS style name (default BEARD_STYLE); 'classic' is the original layered beard.
    hair: a HAIRS style name (default HAIR_STYLE); 'classic' is the original full cap.
    """
    global SKIN,SKIN_SH,SKIN_HI,LIP,HAIR,HAIR_HI,BEARD,BEARD_HI,BROW,IRIS,TEE,TEE_SH,TEE_HI
    spec=spec or {};body=spec.get('body',{});head=spec.get('head',{});outfit=spec.get('outfit',{});hair_spec=head.get('hair',{})
    rgb=lambda v: tuple(int(v[i:i+2],16) for i in (1,3,5))
    SKIN=rgb(body.get('skin','#E2B693'));SKIN_SH=mix(SKIN,(60,25,15),.22);SKIN_HI=mix(SKIN,(255,240,215),.25)
    LIP=rgb(head.get('lip','#CC8678'));HAIR=rgb(hair_spec.get('colour','#2E2018'));HAIR_HI=mix(HAIR,(180,150,110),.35)
    BEARD=HAIR;BEARD_HI=HAIR_HI;BROW=HAIR;IRIS=rgb(head.get('eyes',{}).get('iris','#58341E'))
    TEE=rgb(outfit.get('colour','#34473D'));TEE_SH=mix(TEE,(0,0,0),.25);TEE_HI=mix(TEE,(255,245,220),.10)
    hair_style=hair_spec.get('style','short-curly-fade');facial=head.get('facial_hair','none')
    P = blend_pose(pose, pose_to or pose, pose_t)
    layer = Image.new('RGBA', (LW * SS, LH * SS), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)

    def T(p):  # body space -> layer pixels
        return ((OX + p[0]*body.get('shoulders',1)) * SS, (OY + p[1] + (shoulder_dy if p[1] > -40 else 0)) * SS)

    hx, hy = 0 + head_dx, -26 + head_dy  # head pivot (top of neck)
    ca, sa = math.cos(math.radians(tilt)), math.sin(math.radians(tilt))
    def H(p):  # head space (origin at pivot) -> layer pixels, with tilt
        px, py = p[0], p[1]
        return ((OX + hx + px * ca - py * sa) * SS, (OY + hy + px * sa + py * ca) * SS)

    def poly(pts, fill, fn=T):
        d.polygon([fn(p) for p in pts], fill=fill)

    def limb(p0, p1, w0, w1, col):
        (x0, y0), (x1, y1) = T(p0), T(p1)
        ang = math.atan2(y1 - y0, x1 - x0)
        nx, ny = -math.sin(ang), math.cos(ang)
        a, b = w0 * SS / 2, w1 * SS / 2
        d.polygon([(x0 + nx * a, y0 + ny * a), (x1 + nx * b, y1 + ny * b), (x1 - nx * b, y1 - ny * b), (x0 - nx * a, y0 - ny * a)], fill=col)
        d.ellipse((x0 - a, y0 - a, x0 + a, y0 + a), fill=col)
        d.ellipse((x1 - b, y1 - b, x1 + b, y1 + b), fill=col)

    def arm(side, wob=None):
        sgn = 1 if side == 'r' else -1
        (ex, ey), (hx_, hy_) = P[side]
        if wob: hx_, hy_ = hx_ + wob[0], hy_ + wob[1]
        sh = (sgn * 165, 62)
        el = (sgn * ex, ey)
        hd = (sgn * hx_, hy_)
        long_sleeve=outfit.get('top','tee')!='tee'
        mid=(lerp(sh[0],el[0],.45),lerp(sh[1],el[1],.45))
        limb(sh,el,64,54,TEE_SH if long_sleeve else SKIN_SH)
        limb(sh,mid,78,72,TEE_SH)
        fl=math.hypot(hd[0]-el[0],hd[1]-el[1]) or 1
        wr=(hd[0]-(hd[0]-el[0])/fl*30,hd[1]-(hd[1]-el[1])/fl*30)
        if long_sleeve:
            cuff=(lerp(el[0],wr[0],.65),lerp(el[1],wr[1],.65));limb(el,cuff,58,49,TEE);limb(cuff,wr,39,34,SKIN)
        else:limb(el,wr,54,44,SKIN)
        shp, th = hand_shape(pose if pose_t < .5 or not pose_to else pose_to, side, hands)
        draw_hand(d, T, wr, el, side, shp, SKIN, SKIN_SH, SS, 1.45, th)

    if hair_style in ('long-wavy','braids','ponytail','bob'):
        poly(_back_hair() if hair_style=='long-wavy' else [(-110,-290),(-136,-150),(-150,120),(0,155),(150,120),(136,-150),(110,-290)],mix(HAIR,(0,0,0),.25),H)
    if not P['front']:
        arm('r', wobble_r); arm('l')

    # neck + torso
    poly([(-46, -70), (46, -70), (52, 20), (-52, 20)], SKIN_SH)
    torso = [(-48, -6), (-110, 10), (-160, 30), (-192, 58), (-208, 100), (-214, 230), (-206, 420), (206, 420), (214, 230), (208, 100), (192, 58), (160, 30), (110, 10), (48, -6)]
    poly(torso, TEE)
    poly([(-206, 120), (-214, 230), (-206, 420), (-150, 420), (-170, 160)], TEE_SH)
    poly([(48, -6), (118, 14), (150, 30), (60, 26)], TEE_HI)
    # crew neckline
    poly(ell(0, -4, 54, 26, 24, 0, 180), SKIN_SH)
    d.line([T(p) for p in ell(0, -4, 56, 30, 24, 0, 180)], fill=TEE_SH, width=6 * SS)

    if P['front'] and not P['over']:
        arm('l'); arm('r', wobble_r)

    # ---------------- head (head space: origin at top of neck, face centre ~(0,-150))
    fc = (0, -150)
    hs=HAIRS['soft-fade'] if 'soft-fade' in HAIRS else next(iter(HAIRS.values()))
    inv=(ca,sa,OX+hx,OY+hy)
    for side in (-1,1):
        poly(ell(side*100,-150,20,34),SKIN_SH,H)
        poly(ell(side*102,-150,10,22),mix(SKIN_SH,(150,100,80),.4),H)
    poly(soft_face() if head.get('face')=='soft-oval' else ell(0,-160,100,130,64) if head.get('face')=='round' else _face(),SKIN,H);poly(ell(-20,-232,60,24),SKIN_HI,H)
    if hair_style!='bald':
        if hair_style in ('short-curly-fade','buzz','afro'):
            _hair_fade(layer,inv,hs)
            cap,curls=_top_hair(.3 if hair_style=='buzz' else 1.8 if hair_style=='afro' else 1.0,1.1 if hair_style=='afro' else 1.,.8)
            poly(cap,HAIR,H)
            if hair_style!='buzz':
                for cx,cy,r in curls:
                    poly(ell(cx,cy,r,r*.92,18),HAIR,H)
                    ax,ay=H((cx-r*.1,cy-r*.1));rr=r*.55*SS
                    d.arc((ax-rr,ay-rr,ax+rr,ay+rr),200,300,fill=HAIR_HI,width=2*SS)
        else:
            poly([(-112,-140),(-118,-270),(-88,-315),(-32,-338),(30,-337),(88,-310),(118,-260),(110,-140),(88,-240),(42,-284),(0,-302),(-42,-284),(-88,-240)],HAIR,H)
            if hair_style=='bun':poly(ell(72,-326,52,42),HAIR,H)
            if hair_style=='ponytail':poly(ell(115,-160,36,125),HAIR,H)
    # eyes, then brows (shared expressive face, face.py)
    ekw = dict(look=look, wide=wide, lid=lid, squint=squint, eye_smile=eye_smile, droop=droop, blink=blink, bags=bags)
    facekit.eyes(d, H, poly, dict(dx=44, ey=-190, w=23, h=11, iris=9.5, pupil=4.5, skin=SKIN, skin_sh=SKIN_SH,
                               lid_col=mix(SKIN, SKIN_SH, .22), line=BROW, iris_col=IRIS, white=EYE_W, lash=head.get('eyes',{}).get('lashes',False)), ekw, SS)
    facekit.brows(poly, H, dict(dx_in=21, dx_out=84, base_in=-214, base_out=-218, thick=head.get('brows',{}).get('thickness',14), arch=9 if head.get('brows',{}).get('style')=='arched' else 5, col=BROW),
               dict(brow=brow, brow_sad=brow_sad, brow_tilt=brow_tilt, wide=wide))
    # nose
    poly([(-6, -182), (-16, -140), (-24, -128), (-14, -122), (0, -126), (14, -122), (24, -128), (16, -140), (6, -182)], mix(SKIN, SKIN_SH, .45), H)
    poly([(-6, -178), (-3, -146), (3, -146), (6, -178)], mix(SKIN, SKIN_HI, .5), H)
    poly(ell(-11, -126, 6, 3.5, 10), mix(SKIN_SH, (120, 80, 60), .5), H)
    poly(ell(11, -126, 6, 3.5, 10), mix(SKIN_SH, (120, 80, 60), .5), H)
    # beard (sideburns -> jaw -> chin) leaving the cheeks and mouth
    bs = BEARDS.get({'stubble':'stubble','short-beard':'short-even','full-beard':'wide-full'}.get(facial,'wide-full'))
    if facial in ('none','moustache'):
        pass
    elif bs is None:
        poly(_beard(6), mix(BEARD, SKIN_SH, .72), H)  # light stubble on the lower cheeks
        poly(_beard(0), mix(BEARD, SKIN_SH, .45), H)
        poly(_core(), BEARD, H)                         # fuller at the jaw and chin
        _stubble(d, H)
    else:
        _beard_field(layer, inv, bs, 'beard', smile, hs is not None)
    # mouth: lips peeking between moustache and beard
    if vis is not None: mouth, mouth_o = 0.0, 0.0           # the mouth kit (visemes + mouth micros) drives it
    mo = clamp01(max(mouth, mouth_o * .55))
    if vis is not None and mouthkit.visible(vis):
        mouthkit.draw(d, poly, H, SS, -101, 23, vis, dict(lip=LIP, lip_sh=mix(LIP, (110, 60, 50), .35), inner=(70, 34, 32),
                      teeth=(240, 232, 222), tongue=(196, 100, 100), line=mix(LIP, (120, 60, 50), .5)), lip_k=.8)
    elif mo > .05:
        poly(ell(0, -100 + 3 * mo, 22 * (1 - .42 * mouth_o) * (1 + .12 * max(0, smile)), 4 + 14 * mo + 7 * mouth_o, 24), (70, 34, 32), H)
        if mo > .3: poly(ell(0, -110 + 3 * mo, 15, 3, 12), (240, 232, 222), H)
    else:
        g = clamp01((smile - .45) / .5)
        if g > 0:   # a real grin: open crescent with the top teeth
            cy = -106 - 5 * g
            top = [(-30 - 4 * g, cy), (-14, -107), (0, -106), (14, -107), (30 + 4 * g, cy)]
            bot = [(30 + 4 * g, cy), (16, -97 + 6 * g), (0, -93 + 9 * g), (-16, -97 + 6 * g)]
            poly(top + bot, (70, 34, 32), H)
            teeth = [(-26 - 3 * g, cy + 1), (-12, -106), (0, -105), (12, -106), (26 + 3 * g, cy + 1), (14, -101 + 2 * g), (0, -100 + 3 * g), (-14, -101 + 2 * g)]
            poly(teeth, (242, 236, 226), H)
            d.line([H(p) for p in bot] + [H(top[0])], fill=LIP, width=3 * SS, joint='curve')
        else:
            k = 6 * smile
            poly([(-29, -103 - k), (-12, -108), (0, -106), (12, -108), (29, -103 - k), (14, -94 - .3 * k), (0, -91), (-14, -94 - .3 * k)], LIP, H)
            d.line([H((-26, -102 - k)), H((0, -100 - .3 * k)), H((26, -102 - k))], fill=mix(LIP, (120, 60, 50), .5), width=2 * SS)
    # moustache
    must = [(-44, -104 + 4 * smile), (-30, -118), (-10, -121), (0, -118), (10, -121), (30, -118), (44, -104 + 4 * smile), (26, -110), (0, -109), (-26, -110)]
    if facial=='none': pass
    elif bs is None: poly(must, mix(BEARD, SKIN_SH, .25), H)
    else: _beard_field(layer, inv, bs, 'must', smile)
    if hair_style=='long-wavy':
        for side in (-1,1):poly(_curtain(side),HAIR,H)
        for strand in _strands():d.line([H(p) for p in strand],fill=mix(HAIR,HAIR_HI,.55),width=3*SS,joint='curve')
        poly([(-16,-320),(16,-320),(18,-262),(0,-258),(-18,-262)],HAIR,H)
        d.line([H((0,-318)),H((0,-270))],fill=mix(HAIR,SKIN_SH,.4),width=2*SS)
    elif hair_style in ('braids','bob'):
        end=65 if hair_style=='braids' else -50
        for side in (-1,1):
            poly([(side*5,-302),(side*72,-285),(side*102,-220),(side*103,end),(side*148,end-12),(side*126,-230),(side*90,-310),(side*32,-333)],HAIR,H)
            if hair_style=='braids':
                for yy in range(-210,end,22):poly(ell(side*121,yy,18,17),mix(HAIR,HAIR_HI,.2),H)
    top=outfit.get('top','tee');accessory=outfit.get('accessory','none')
    if top in ('shirt','blazer'):
        poly([(-54,0),(-90,30),(-28,120),(0,40)],TEE_HI)
        poly([(54,0),(90,30),(28,120),(0,40)],TEE_SH)
        d.line([T((0,55)),T((0,420))],fill=TEE_SH,width=4*SS)
    if top=='hoodie':
        d.line([T((-45,20)),T((-35,140))],fill=TEE_HI,width=5*SS)
        d.line([T((45,20)),T((35,140))],fill=TEE_HI,width=5*SS)
    if top in ('sweater','knit-sweater'):
        for xx in range(-145,150,14):d.line([T((xx,150)),T((xx,400))],fill=mix(TEE,TEE_SH,.4),width=SS)
    if accessory in ('necklace','gold-necklace'):d.line([T(p) for p in ell(0,5,66,58,30,0,180)],fill=(232,196,120),width=5*SS)
    if accessory=='glasses':
        for side in (-1,1):d.line([H(p) for p in ell(side*44,-190,34,23,40)],fill=BROW,width=4*SS)
        d.line([H((-10,-190)),H((10,-190))],fill=BROW,width=4*SS)
    if accessory=='earrings':
        for side in (-1,1):d.line([H(p) for p in ell(side*109,-121,10,17,30)],fill=(232,196,120),width=3*SS)
    if accessory=='cap':poly([(-116,-267),(-100,-315),(65,-330),(112,-272),(150,-253),(-116,-253)],TEE,H)
    if P['front'] and P['over']:      # hands on the face/head: in front of it
        arm('l'); arm('r', wobble_r)
    # downsample and composite
    out = facekit.place(img, layer, x - OX * scale, y - OY * scale, scale / SS, alpha)   # sub-pixel: no shimmer
    return out

# ---------------------------------------------------------------- soft beard
# One continuous, short beard drawn as a density field: densest at the chin, joined to the
# moustache around the mouth, fading up the sides into the skin fade (like the reference sheet).
BEARD_STYLE = 'wide-full'      # 'classic' = the first films
BEARDS = {
    'soft-fade':     dict(density=.86, chin=1.00, lift=0,  fade=.70, soft=5, grain=.22),
    'short-even':    dict(density=.74, chin=.90,  lift=-4, fade=.45, soft=4, grain=.20),
    'stubble':       dict(density=.64, chin=.86,  lift=-6, fade=.60, soft=6, grain=.24),
    'sharp-line':    dict(density=.90, chin=.95,  lift=4,  fade=.35, soft=2, grain=.18),
    'chin-weighted': dict(density=.88, chin=1.06, lift=-2, fade=.90, soft=5, grain=.22),
    'short-wide':    dict(density=.86, chin=.45,  lift=-2, fade=.75, soft=4, grain=.22),
    'wide-full':     dict(density=.90, chin=.80,  lift=0,  fade=.60, soft=5, grain=.22),
}
_TOP_X = np.array([0, 30, 47, 62, 78, 91, 97, 104], float)
_TOP_Y = np.array([-86, -92, -107, -110, -117, -134, -160, -186], float)

def _ss(e0, e1, v):
    t = np.clip((v - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)

def _beard_field(layer, inv, st, part, smile=0.0, newface=False):
    ca, sa, cx, cy = inv
    # bounding box of the beard in layer pixels
    corners = [(x, y) for x in (-118, 118) for y in (-200, 8)]
    pts = [((cx + x * ca - y * sa) * SS, (cy + x * sa + y * ca) * SS) for x, y in corners]
    x0 = max(0, int(min(p[0] for p in pts)) - 2); x1 = min(layer.width, int(max(p[0] for p in pts)) + 2)
    y0 = max(0, int(min(p[1] for p in pts)) - 2); y1 = min(layer.height, int(max(p[1] for p in pts)) + 2)
    X, Y = np.meshgrid(np.arange(x0, x1, dtype=np.float32) / SS - cx, np.arange(y0, y1, dtype=np.float32) / SS - cy)
    px, py = X * ca + Y * sa, -X * sa + Y * ca          # head space
    ax = np.abs(px); u = np.clip(ax / 97, 0, 1.2)
    soft = st['soft']
    if part == 'beard':
        if newface:   # hug the jaw: wide at the sides, only a short drop under the chin
            bottom = np.interp(ax, _LOW_W, _LOW_Y) + 3 + 5 * st['chin'] * np.clip(1 - u ** 2, 0, 1)
            edge = np.interp(np.minimum(py, -44), _FACE_Y, _FACE_W) + 2 + 5 * _ss(-130, -70, py)   # below the chin the bottom curve clips
        else:
            bottom = -128 + 108 * st['chin'] * np.clip(1 - u ** 2, 0, 1) ** .6
            bottom = np.maximum(bottom, -152 + 132 * np.sqrt(np.clip(1 - (ax / 96) ** 2, 0, 1)) + 3)   # always cover the jaw
            edge = 97.0
        top = np.interp(ax, _TOP_X, _TOP_Y - st['lift'] * np.array([0, 0, .3, .6, .9, 1, 1, 1]))
        top = top + np.where(ax < 47, 4 * smile * (ax / 47), 0)
        a = _ss(top - soft * .5, top + soft, py) * _ss(bottom + soft * .3, bottom - soft, py) * _ss(edge + 2, edge - 3, ax)
        # degrade: thinner toward the ears and up the sideburns, fullest at the chin
        side = np.clip((u - .55) / .45, 0, 1)
        up = _ss(-100, -175, py)
        a = a * (1 - st['fade'] * side ** 1.5 * (.35 + .65 * up))
        a = a * (.82 + .18 * _ss(-120, -40, py))
        if newface:   # lighter just under the lower lip, like the reference
            a = a * (1 - .4 * np.exp(-((px / 20) ** 2 + ((py + 78) / 11) ** 2)))
    else:  # moustache: a band above the upper lip that meets the beard at the mouth corners
        cl = -104 + 4 * smile
        lip = -108 - 2 * (1 - np.clip(ax / 48, 0, 1) ** 2)
        top = -124 + 6 * np.clip(ax / 50, 0, 1) ** 2
        lip = np.where(ax > 30, lip + (ax - 30) / 18 * (cl - lip + 4), lip)
        a = _ss(top - 2, top + soft * .5, py) * _ss(lip + 1, lip - soft * .4, py) * _ss(52, 45, ax) * .92
    # fixed hair grain (hash noise in head space, so it does not shimmer when the head moves)
    gx, gy = np.floor(px * 1.6), np.floor(py * .9)
    n = np.modf(np.sin(gx * 12.9898 + gy * 78.233) * 43758.5453)[0]
    n = np.abs(n)
    a = np.clip(a * st['density'] * (1 - st['grain'] + st['grain'] * 2 * n), 0, 1)
    if a.max() <= 0: return
    shade = .86 + .18 * n
    rgb = np.empty(a.shape + (3,), np.float32)
    for k in range(3): rgb[..., k] = np.clip(BEARD[k] * shade + (BEARD_HI[k] - BEARD[k]) * .25 * (n > .9), 0, 255)
    arr = np.dstack([rgb, a * 255]).astype(np.uint8)
    patch = Image.fromarray(arr, 'RGBA')
    base = layer.crop((x0, y0, x1, y1))
    layer.paste(Image.alpha_composite(base, patch), (x0, y0))

# ---------------------------------------------------------------- natural hair
# Curls sit on top of the head; the sides are a short skin fade (degrade): darkest just under the
# curls, gone by the top of the ear. volume scales the height of the curl mass, width its spread.
HAIR_STYLE = 'natural'         # with the reference-based head shape ('classic' = the first films)
HAIRS = {
    'natural':      dict(volume=1.00, width=1.00, curl=1.00, fade=.80, fade_low=-186),
    'natural-low':  dict(volume=.80,  width=.97,  curl=.90,  fade=.72, fade_low=-192),
    'natural-tidy': dict(volume=.90,  width=.95,  curl=.80,  fade=.60, fade_low=-200),
}

@lru_cache(None)
def _top_hair(volume, width, curl):
    """Cap polygon and curls for the top hair (head space): a high hairline that recedes a little at
    the temples, an uneven curly mound on top, a few loose curls falling forward."""
    rx = 100 * width
    side = -256                                    # where the cap meets the faded sides
    ry = 60 * volume
    cyy = side - 20                                # centre of the top arc
    out = [(-rx * .86, side + 2), (-rx * .93, side - 6)]          # rounded lower corners, inside the skull
    for a in np.linspace(196, 344, 23):   # superellipse: a broader, flatter top than a circle
        r = math.radians(a)
        c, sn = math.cos(r), math.sin(r)
        out.append((rx * math.copysign(abs(c) ** .75, c), cyy + ry * math.copysign(abs(sn) ** .75, sn)))
    out += [(rx * .93, side - 6), (rx * .86, side + 2)]
    hairline = [(88, -258), (76, -268), (52, -278), (20, -283), (-20, -283), (-52, -278), (-76, -268), (-88, -258)]
    cap = tuple(out + hairline)
    rng = np.random.default_rng(7)
    curls = []
    for a in np.linspace(192, 348, 16):            # bumps on the outline
        r = math.radians(a)
        cr = rng.uniform(13, 19) * curl
        k = 1 - cr * .45 / max(rx, ry)
        curls.append((rx * k * math.cos(r) + rng.uniform(-3, 3), cyy + ry * k * math.sin(r) + rng.uniform(-3, 3), cr))
    for _ in range(18):                            # texture inside the mound
        x = rng.uniform(-rx * .8, rx * .8)
        ytop = cyy - ry * math.sqrt(max(0, 1 - (x / rx) ** 2)) + 14
        curls.append((x, rng.uniform(min(ytop,-286),max(ytop,-286)), rng.uniform(11, 16) * curl))
    for x, dy, r_ in ((-44, -1, 9), (6, 2, 11.5), (40, -2, 8)):   # a few loose curls over the hairline
        y = np.interp(abs(x), [0, 20, 52, 76, 88], [-283, -283, -278, -268, -258])
        curls.append((x, y + dy, r_ * curl))
    return cap, tuple(curls)

# Head shape from the reference sheet: straight sides from temple to cheek, a wide jaw that turns
# at mouth level, a broad, short chin; flatter on top than an egg.
_FACE_Y = np.array([-300, -298, -292, -283, -250, -213, -180, -150, -120, -100, -80, -62, -48, -38, -32, -30], float)
_FACE_W = np.array([0, 30, 58, 77, 88, 92, 94, 94, 92, 89, 84, 74, 60, 42, 24, 0], float)
_LOW_Y = _FACE_Y[7:][::-1]; _LOW_W = _FACE_W[7:][::-1]       # jaw: width -> bottom edge

@lru_cache(None)
def _face():
    right = list(zip(_FACE_W, _FACE_Y))
    return tuple(right + [(-x, y) for x, y in reversed(right)])

@lru_cache(None)
def _skull():
    pts = []
    for a in np.linspace(0, 360, 72, endpoint=False):
        c, sn = math.cos(math.radians(a)), math.sin(math.radians(a))
        pts.append((103 * math.copysign(abs(c) ** (2 / 2.6), c), -200 + 118 * math.copysign(abs(sn) ** (2 / 2.6), sn)))
    return tuple(pts)

def _hair_fade(layer, inv, st, back=False):
    """The faded sides: short hair over the skull, fading to skin above the ears."""
    ca, sa, cx, cy = inv
    corners = [(x, y) for x in (-112, 112) for y in (-300, -80 if back else -170)]
    pts = [((cx + x * ca - y * sa) * SS, (cy + x * sa + y * ca) * SS) for x, y in corners]
    x0 = max(0, int(min(p[0] for p in pts)) - 2); x1 = min(layer.width, int(max(p[0] for p in pts)) + 2)
    y0 = max(0, int(min(p[1] for p in pts)) - 2); y1 = min(layer.height, int(max(p[1] for p in pts)) + 2)
    X, Y = np.meshgrid(np.arange(x0, x1, dtype=np.float32) / SS - cx, np.arange(y0, y1, dtype=np.float32) / SS - cy)
    px, py = X * ca + Y * sa, -X * sa + Y * ca
    ax = np.abs(px)
    skull = (np.abs(px / 103) ** 2.6 + np.abs((py + 200) / 118) ** 2.6) <= 1.0
    side = 1.0 if back else _ss(62, 90, ax)         # keep the forehead and temples' front clear
    vert = _ss(st['fade_low'], -258, py)            # degrade: gone at the ear top, darkest under the curls
    a = skull * side * (st['fade'] * vert ** 1.4 + (1 - st['fade']) * vert ** 8)   # reaches full colour under the curls
    gx, gy = np.floor(px * 1.8), np.floor(py * 1.8)
    n = np.abs(np.modf(np.sin(gx * 12.9898 + gy * 78.233) * 43758.5453)[0])
    a = np.clip(a * (.8 + .4 * n), 0, 1)
    if a.max() <= 0: return
    rgb = np.empty(a.shape + (3,), np.float32)
    for k in range(3): rgb[..., k] = HAIR[k] * (.9 + .2 * n)
    patch = Image.fromarray(np.dstack([rgb, a * 255]).astype(np.uint8), 'RGBA')
    base = layer.crop((x0, y0, x1, y1))
    layer.paste(Image.alpha_composite(base, patch), (x0, y0))

def clamp01(v): return 0.0 if v < 0 else 1.0 if v > 1 else v

@lru_cache(None)
def _curls():
    rng = np.random.default_rng(3)
    pts = []
    # a dense band of curls along the top and front of the head
    for a in np.linspace(196, 344, 15):
        r = rng.uniform(18, 25)
        rad = math.radians(a)
        pts.append((112 * math.cos(rad), -232 + 108 * math.sin(rad) + rng.uniform(-4, 4), r))
    for a in np.linspace(205, 335, 11):
        rad = math.radians(a)
        pts.append((86 * math.cos(rad) + rng.uniform(-6, 6), -238 + 82 * math.sin(rad), rng.uniform(17, 22)))
    for k in range(9):  # curls falling over the hairline
        x = -78 + k * 19 + rng.uniform(-4, 4)
        pts.append((x, -262 + rng.uniform(-6, 6) + 6 * abs(x) / 80, rng.uniform(14, 18)))
    return tuple(pts)

@lru_cache(None)
def _beard(lift=0):
    """Beard outline: jaw/chin ellipse below, cheek line above; lift raises the cheek line."""
    outer = [_jaw(a) for a in range(0, 181, 6)]
    cheek_l = [(-97, -150), (-91, -128), (-78, -112), (-62, -103), (-47, -99)]
    cheek_r = [(-x, y) for x, y in reversed(cheek_l)]
    top = [(x, y - lift * (1 - abs(x) / 120)) for x, y in cheek_l + [(-30, -112), (0, -114), (30, -112)] + cheek_r]
    return tuple([(97, -156)] + outer + [(-97, -156)] + top)

def _jaw(a):
    r = math.radians(a)
    sn = math.sin(r)
    return (97 * math.cos(r) * (1 - .22 * sn ** 6), -128 + 118 * sn ** .9)

@lru_cache(None)
def _core():
    """Denser beard: thin at the sides, full at the chin."""
    outer = [_jaw(a) for a in range(0, 181, 6)]
    inner = [(x * .9, y + 12 + 26 * (1 - abs(x) / 100)) for x, y in reversed([_jaw(a) for a in range(0, 181, 12)])]
    top = [(-58, -100), (-30, -96), (0, -95), (30, -96), (58, -100)]
    side = [(x * .95, y) for x, y in outer]
    pts = side + [(-88, -120)] + [(-60, -88), (-34, -72), (0, -68), (34, -72), (60, -88)] + [(88, -120)]
    return tuple(pts)

@lru_cache(None)
def _fuzz():
    rng = np.random.default_rng(11)
    pts = []
    for a in np.linspace(4, 176, 90):
        r = math.radians(a)
        x, y = _jaw(a)
        nx, ny = math.cos(r), math.sin(r)
        L = rng.uniform(1.5, 3.5)
        pts.append(((x - nx * 3, y - ny * 3), (x + nx * L + rng.uniform(-2, 2), y + ny * L)))
    inner = [(rng.uniform(-80, 80), rng.uniform(-80, -20)) for _ in range(60)]
    return tuple(pts), tuple(inner)

def _stubble(d, H):
    edge, inner = _fuzz()
    for a, b in edge:
        d.line([H(a), H(b)], fill=mix(BEARD, SKIN_SH, .3), width=2)
    for (px, py) in inner:
        if (px / 100) ** 2 + ((py + 60) / 70) ** 2 > 1: continue
        d.line([H((px, py)), H((px + 1.5, py + 5))], fill=BEARD_HI, width=2)


def character_back(img, x, y, scale=1.0, tilt=0.0, arms_forward=True, alpha=1.0):
    """The character from behind (over-the-shoulder shots): back of the curly head, faded nape, shoulders."""
    layer = Image.new('RGBA', (LW * SS, LH * SS), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    T = lambda p: ((OX + p[0]) * SS, (OY + p[1]) * SS)
    ca, sa = math.cos(math.radians(tilt)), math.sin(math.radians(tilt))
    H = lambda p: ((OX + p[0] * ca - (p[1] - 26) * sa) * SS, (OY - 26 + p[0] * sa + (p[1]) * ca) * SS)
    poly = lambda pts, fill, fn=T: d.polygon([fn(p) for p in pts], fill=fill)
    torso = [(-48, -6), (-110, 10), (-160, 30), (-192, 58), (-208, 100), (-214, 230), (-206, 420), (206, 420), (214, 230), (208, 100), (192, 58), (160, 30), (110, 10), (48, -6)]
    if arms_forward:  # upper arms reach forward to the keyboard, so we see them foreshortened
        for s_ in (-1, 1):
            poly(ell(s_ * 200, 120, 48, 92), SKIN_SH)
            poly(ell(s_ * 190, 70, 54, 56), TEE_SH)
    poly(torso, TEE)
    poly([(-30, -6), (30, -6), (14, 200), (-14, 200)], TEE_SH)  # spine shadow
    poly([(-46, -150), (46, -150), (64, 10), (90, 30), (-90, 30), (-64, 10)], SKIN_SH)
    for s_ in (-1, 1):
        poly(ell(s_ * 100, -165, 20, 34), SKIN_SH, H)
    hs = HAIRS.get(HAIR_STYLE)
    if hs is not None:
        # same look as the front: curls on top, a soft skin fade down the back and sides
        poly(_skull(), mix(SKIN, SKIN_SH, .25), H)
        _hair_fade(layer, (ca, sa, OX + 26 * sa, OY - 26), dict(hs, fade_low=-112), back=True)
        cap, curls = _top_hair(hs['volume'], hs['width'], hs['curl'])
        cap = cap[:27] + ((60, -250), (0, -248), (-60, -250))    # the outline, closed by a straight nape line
        curls = curls[:-3]
    else:
        poly(ell(0, -178, 96, 112, 64), mix(SKIN, HAIR, .4), H)        # faded nape
        cap = [(-104, -170), (-110, -210), (-106, -262), (-80, -312), (-40, -336), (0, -340), (40, -336), (80, -312), (106, -262), (110, -210), (104, -170),
               (80, -148), (40, -134), (0, -130), (-40, -134), (-80, -148)]
        curls = _curls()
    poly(cap, HAIR, H)
    for (cx, cy, r) in curls:
        poly(ell(cx, cy, r, r * .92, 18), HAIR, H)
        ax, ay = H((cx - r * .1, cy - r * .1)); rr = r * .55 * SS
        d.arc((ax - rr, ay - rr, ax + rr, ay + rr), 200, 300, fill=HAIR_HI, width=2 * SS)
    for k in range(10 if hs is None else 0):  # curls over the crown, seen from behind
        cx, cy = -70 + k * 15.5, -300 + 8 * math.sin(k)
        poly(ell(cx, cy, 20, 18, 18), HAIR, H)
        ax, ay = H((cx - 2, cy - 2)); rr = 11 * SS
        d.arc((ax - rr, ay - rr, ax + rr, ay + rr), 200, 300, fill=HAIR_HI, width=2 * SS)
    out = facekit.place(img, layer, x - OX * scale, y - OY * scale, scale / SS, alpha)

_FY = np.array([-300, -298, -292, -283, -250, -213, -180, -150, -120, -100, -80, -64, -52, -42, -36, -33], float)
_FW = np.array([0, 30, 56, 74, 84, 88, 89, 88, 84, 78, 68, 55, 42, 28, 14, 0], float)

@lru_cache(None)
def soft_face():
    right = list(zip(_FW, _FY))
    return tuple(right + [(-x, y) for x, y in reversed(right)])

@lru_cache(None)
def _back_hair():
    """Long wavy hair behind the head and shoulders (head space)."""
    right = []
    for a in np.linspace(-90, 0, 14):                      # around the top of the skull
        r = math.radians(a)
        right.append((118 * math.cos(r), -222 + 114 * math.sin(r)))
    for y in np.linspace(-212, 128, 26):                    # waves, widening down to the shoulders
        k = (y + 222) / 350
        right.append((118 + 64 * k ** 1.2 + 8 * math.sin((y + 222) / 30), y))
    right += [(150, 152), (122, 134), (92, 154), (60, 138), (30, 150)]
    right.append((0, 140))
    left = [(-x, y) for x, y in reversed(right[1:-1])]
    return tuple(right + left)

def _curtain_edges(s):
    outer = []
    for a in np.linspace(0, 1, 12):                         # from the part over the crown
        outer.append((s * (6 + 110 * math.sin(a * math.pi / 2)), -318 + 92 * (1 - math.cos(a * math.pi / 2))))
    for y in np.linspace(-222, 116, 26):
        k = (y + 222) / 338
        outer.append((s * (114 + 36 * k ** 1.2 + 7 * math.sin((y + 222) / 32)), y))
    tip = [(s * 146, 140), (s * 124, 170), (s * 104, 150)]
    inner = []
    for y in np.linspace(130, -214, 26):
        if y > -130: x = 80 + 7 * math.sin(y / 24) + 6 * max(0, (y + 30) / 160)
        else: x = 86
        inner.append((s * x, y))
    for a in np.linspace(0, 1, 10):                         # back up to the part
        inner.append((s * (86 - 80 * a ** 1.2), -214 - 50 * math.sin(a * math.pi / 2)))
    return outer, tip, inner

@lru_cache(None)
def _curtain(side):
    """Front locks framing the face from the middle part, falling over the shoulder."""
    o, t, i = _curtain_edges(side)
    return tuple(o + t + i)

@lru_cache(None)
def _strands():
    """Highlight strands that follow the locks (inside their silhouette)."""
    out = []
    for s in (-1, 1):
        for f, ph in ((.3, 0), (.55, 1.7), (.78, 3.1)):
            pts = []
            for y in np.linspace(-236, 120, 22):
                k = (y + 222) / 338
                xo = 114 + 36 * max(0, k) ** 1.2 + 7 * math.sin((y + 222) / 32)
                xi = 86 if y < -130 else 80 + 7 * math.sin(y / 24)
                pts.append((s * (xi + (xo - xi) * f + 3 * math.sin(y / 20 + ph)), y))
            out.append(tuple(pts))
    return tuple(out)
