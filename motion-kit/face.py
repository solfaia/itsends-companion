"""Shared eyes and brows for the cast.

Expression controls (all optional, 0 = neutral):
  brow      -1 frown (inner ends down) .. +1 raised (surprise, interest)
  brow_sad   0..1 inner ends up, outer ends down (worry, sadness, pleading)
  brow_tilt -1..1 one brow up, the other down (skeptical, playful)
  wide       0..1 eyes opened wide, white above the iris, smaller pupils (surprise, shock, fear)
  lid        0..1 upper lid lowered (tired, bored, relaxed, sly)
  squint     0..1 lower lid pushed up by the cheeks (a real smile, focus, suspicion)
  eye_smile  0..1 smiling eyes; above ~.85 they become happy arcs (laughing, delight). Separate from the mouth.
  droop      0..1 outer corners of the upper lid fall (sad, tired)
  bags       0..1 under-eye shadow (tired)
  look      (x, y) gaze -1..1
  blink      0..1 (partial values = the lid on its way down/up)
"""
import math

def _mix(c1, c2, t): return tuple(int(a + (b - a) * t) for a, b in zip(c1, c2))

def eyes(d, H, poly, st, ex_kw, SS):
    """st: style dict with keys dx, ey, w, h, iris, pupil, skin, skin_sh, lid_col, line, iris_col, white, lash (bool)."""
    look = ex_kw.get('look', (0.0, 0.0))
    wide = ex_kw.get('wide', 0.0); lid = ex_kw.get('lid', 0.0); squint = ex_kw.get('squint', 0.0)
    eye_smile = ex_kw.get('eye_smile', 0.0); droop = ex_kw.get('droop', 0.0); blink = ex_kw.get('blink', 0.0)
    bags = ex_kw.get('bags', 0.0)
    closed = max(lid * (1 - wide), blink)
    w = st['w'] * (1 + .07 * wide)
    lx, ly = look
    for s in (-1, 1):
        ex, ey = s * st['dx'], st['ey']
        # happy arcs (laughing eyes) / fully closed
        if blink > .85 or (eye_smile > .85 and wide < .3):
            k = -1 if (eye_smile > .85 and blink <= .85) else 1
            pts = [(ex - w, ey + 3), (ex - w * .45, ey + 10 * k), (ex, ey + 12 * k), (ex + w * .45, ey + 10 * k), (ex + w, ey + 3)]
            d.line([H(p) for p in pts], fill=st['line'], width=(6 if st['lash'] else 5) * SS, joint='curve')
            if st['lash']: d.line([H((ex + s * w * .95, ey)), H((ex + s * (w + 9), ey - 6))], fill=st['line'], width=4 * SS)
            continue
        up = st['h'] * (1 + .75 * wide) * (1 - closed) * (1 - .25 * eye_smile)       # upper opening
        lo = st['h'] * .8 * (1 + .35 * wide) * (1 - .75 * max(squint, eye_smile * .8))  # lower opening
        def top(a):   # a: 180 (inner/outer) .. 0, upper curve with outer droop
            c, sn = math.cos(math.radians(a)), math.sin(math.radians(a))
            outer = max(0.0, c * s)                          # 0 inner .. 1 outer corner
            return (ex + w * c, ey - up * sn + droop * 7 * outer * sn ** .5 * (1 - closed))
        def bot(a):
            c, sn = math.cos(math.radians(a)), math.sin(math.radians(a))
            return (ex + w * c, ey + lo * sn)
        ups = [top(a) for a in range(180, -1, -12)]
        los = [bot(a) for a in range(0, 181, 12)]
        poly(ups + los, st['white'], H)
        # iris + pupil (smaller when wide), then lids cover anything outside the opening
        ir = st['iris'] * (1 - .18 * wide); pr = st['pupil'] * (1 - .4 * wide)
        ix, iy = ex + lx * (w * .36), ey - 1 + ly * 4
        def ell(cx, cy, r, n=22): return [(cx + r * math.cos(t * 2 * math.pi / n), cy + r * math.sin(t * 2 * math.pi / n)) for t in range(n)]
        poly(ell(ix, iy, ir), st['iris_col'], H)
        poly(ell(ix, iy, pr, 16), (16, 10, 8), H)
        poly(ell(ix - ir * .33, iy - ir * .33, max(1.8, ir * .24), 10), (255, 255, 255), H)
        lidc = st['lid_col']
        poly(ups + [(ex + w + 4, ey - 2), (ex + w + 4, ey - 30), (ex - w - 4, ey - 30), (ex - w - 4, ey - 2)], lidc, H)
        poly(los + [(ex - w - 4, ey + 2), (ex - w - 4, ey + 26), (ex + w + 4, ey + 26), (ex + w + 4, ey + 2)], st['skin'], H)
        # upper lid line (thick, with lashes when the character has them); a soft crease above when the lid is heavy
        d.line([H(p) for p in ups], fill=st['line'], width=(6 if st['lash'] else 4) * SS, joint='curve')
        if st['lash']:
            o = ups[0] if s > 0 else ups[-1]
            d.line([H(o), H((o[0] + s * 9, o[1] - 7))], fill=st['line'], width=4 * SS)
            d.line([H((o[0] - s * 6, o[1] - 2)), H((o[0] + s * 1, o[1] - 9))], fill=st['line'], width=3 * SS)
        if lid > .2 or droop > .3:
            d.line([H((ex - w * .8, ey - up - 7)), H((ex, ey - up - 10)), H((ex + w * .8, ey - up - 7))], fill=st['skin_sh'], width=2 * SS, joint='curve')
        if squint > .15 or eye_smile > .2:   # lower lid line: the cheek pushing up
            d.line([H(p) for p in los[2:-2]], fill=_mix(st['skin'], st['skin_sh'], .9), width=2 * SS, joint='curve')
        if bags > .05:
            d.arc([H((ex - w * .85, ey + lo + 2))[0], H((ex - w * .85, ey + lo + 2))[1], H((ex + w * .85, ey + lo + 16))[0], H((ex + w * .85, ey + lo + 16))[1]],
                  20, 160, fill=_mix(st['skin_sh'], (140, 100, 130), bags), width=3 * SS)

def brows(poly, H, st, ex_kw):
    """st: dx_in, dx_out, base_in, base_out, thick, col, arch (the peak) ."""
    brow = ex_kw.get('brow', 0.0); sad = ex_kw.get('brow_sad', 0.0); tilt = ex_kw.get('brow_tilt', 0.0)
    wide = ex_kw.get('wide', 0.0)
    for s in (-1, 1):
        lift = 10 * max(0, brow) + 6 * wide - 8 * max(0, -brow) + s * 9 * tilt
        iy = st['base_in'] - lift - 19 * sad
        oy = st['base_out'] - lift * .55 + 9 * sad
        my = (iy + oy) / 2 - st['arch'] * (1 - .6 * sad) - 3 * max(0, brow)
        th = st['thick']
        xi, xo = s * st['dx_in'], s * st['dx_out']
        xm = (xi + xo) / 2
        topl = [(xi, iy - th * .6), (xm, my - th * .55), (xo, oy - th * .25)]
        botl = [(xo + s * 2, oy + th * .3), (xm, my + th * .5), (xi, iy + th * .5)]
        poly(topl + botl, st['col'], H)


def place(img, layer, x0, y0, f, alpha=1.0):
    """Paste a supersampled RGBA layer scaled by f with its top-left at the exact (float) point (x0, y0).
    Sub-pixel accurate: the character moves and scales as smoothly as the camera plate behind it, instead of
    snapping to whole pixels and rounding its size (that read as a constant tiny side-to-side shake)."""
    import math as _m
    from PIL import Image as _I
    ix, iy = _m.ceil(x0), _m.ceil(y0)
    fx, fy = ix - x0, iy - y0; k = 1 / f
    w, h = int(layer.width * f - fx), int(layer.height * f - fy)
    if w < 1 or h < 1: return None
    out = layer.resize((w, h), _I.Resampling.LANCZOS, box=(fx * k, fy * k, fx * k + w * k, fy * k + h * k))
    if alpha < .999: out.putalpha(out.getchannel('A').point(lambda v: int(v * alpha)))
    if img.mode == 'RGB': img.paste(out, (ix, iy), out)
    else:
        cx, cy = max(0, -ix), max(0, -iy)
        if cx or cy: out = out.crop((cx, cy, out.width, out.height))
        img.alpha_composite(out, (ix + cx, iy + cy))
    return out
