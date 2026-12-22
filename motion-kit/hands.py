"""Cartoon hands for the cast: palm, four fingers and a thumb, oriented along the forearm.

draw_hand(d, T, wrist, elbow, side, shape, skin, skin_sh, SS, scale=1.0, thumb='in')
  T: body-space -> layer-pixel transform used by the rig; wrist/elbow in body space.
  shape: open | relaxed | fist | point | palm (open, fingers together, facing camera) | grip (holding something)
  thumb: 'in' points towards the body's midline, 'out' away from it.
"""
import math

SHAPES = {   # per finger (index, middle, ring, little): (length, spread angle, curl 0..1)
    'open':    [(34, -.20, 0), (38, -.07, 0), (36, .06, 0), (29, .19, 0)],
    'palm':    [(34, -.08, 0), (38, -.02, 0), (36, .03, 0), (29, .08, 0)],
    'relaxed': [(30, -.10, .35), (33, -.03, .4), (31, .04, .45), (25, .10, .5)],
    'fist':    [(30, -.05, 1), (32, 0, 1), (30, .05, 1), (25, .09, 1)],
    'point':   [(40, -.04, 0), (32, 0, 1), (30, .05, 1), (25, .09, 1)],
    'grip':    [(30, -.06, .7), (33, 0, .7), (31, .05, .7), (25, .1, .75)],
}
THUMB = {'open': (30, .95, 0), 'palm': (28, .55, 0), 'relaxed': (27, .6, .2), 'fist': (24, .25, .6),
         'point': (26, .45, .3), 'grip': (26, .5, .4)}

def _mix(c1, c2, t): return tuple(int(a + (b - a) * t) for a, b in zip(c1, c2))

def draw_hand(d, T, wrist, elbow, side, shape, skin, skin_sh, SS, scale=1.0, thumb='in'):
    ang = math.atan2(wrist[1] - elbow[1], wrist[0] - elbow[0])
    fx, fy = math.cos(ang), math.sin(ang)          # forward (along the forearm)
    nx, ny = -fy, fx                               # across the hand
    sgn = 1 if side == 'r' else -1
    mid = (-sgn, 0.0)                              # towards the body's midline
    tside = 1 if (nx * mid[0] + ny * mid[1]) > 0 else -1
    if thumb == 'out': tside = -tside
    k = scale
    def P(u, v):                                   # hand space (u forward, v across) -> layer px
        return T((wrist[0] + (u * fx + v * nx) * k, wrist[1] + (u * fy + v * ny) * k))
    def capsule(p0, p1, w, col):
        (x0, y0), (x1, y1) = p0, p1
        a = math.atan2(y1 - y0, x1 - x0); ux, uy = -math.sin(a), math.cos(a); r = w * k * SS / 2
        d.polygon([(x0 + ux * r, y0 + uy * r), (x1 + ux * r, y1 + uy * r), (x1 - ux * r, y1 - uy * r), (x0 - ux * r, y0 - uy * r)], fill=col)
        d.ellipse((x0 - r, y0 - r, x0 + r, y0 + r), fill=col); d.ellipse((x1 - r, y1 - r, x1 + r, y1 + r), fill=col)
    fing = SHAPES.get(shape, SHAPES['relaxed'])
    edge = _mix(skin, skin_sh, .85)
    # fingers first (behind the palm's knuckle line), each with a darker rim so they read separately
    base_v = [-17, -6, 5, 15]
    segs = []
    for i, (L, spread, curl) in enumerate(fing):
        v0 = base_v[i] * -tside
        b = (40, v0)
        if curl >= .95:                           # folded: a knuckle bump only
            tip = (40 + 11, v0 + spread * 8)
            segs.append((b, tip, 13.5))
            continue
        a1 = spread * -tside
        L1 = L * (1 - .45 * curl)
        mid_p = (b[0] + L1 * .55 * math.cos(a1), b[1] + L1 * .55 * math.sin(a1))
        a2 = a1 + curl * 1.2 * tside               # curl bends the tip towards the palm
        tip = (mid_p[0] + L1 * .45 * math.cos(a2), mid_p[1] + L1 * .45 * math.sin(a2))
        segs.append((b, mid_p, 13)); segs.append((mid_p, tip, 12.5))
    for p0, p1, w in segs: capsule(P(*p0), P(*p1), w + 3.5, edge)
    for p0, p1, w in segs: capsule(P(*p0), P(*p1), w, skin)
    # palm
    palm = [(-4, -16), (6, -21), (36, -22), (46, -15), (47, 0), (46, 15), (36, 22), (6, 21), (-4, 16)]
    d.polygon([P(u, v) for u, v in palm], fill=skin)
    d.line([P(40, -20), P(43, 0), P(40, 20)], fill=_mix(skin, skin_sh, .55), width=max(1, int(2 * SS * k)))
    # thumb from the side of the palm
    tl, tang, tcurl = THUMB.get(shape, THUMB['relaxed'])
    root = (12, 17 * tside)
    a1 = tang * tside
    m = (root[0] + tl * .55 * math.cos(a1), root[1] + tl * .55 * math.sin(a1))
    a2 = a1 - tcurl * 1.1 * tside
    tip = (m[0] + tl * .5 * math.cos(a2), m[1] + tl * .5 * math.sin(a2))
    capsule(P(*root), P(*m), 18, edge); capsule(P(*m), P(*tip), 16, edge)
    capsule(P(*root), P(*m), 15, skin); capsule(P(*m), P(*tip), 13, skin)
