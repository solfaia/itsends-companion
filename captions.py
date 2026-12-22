"""Dynamic word-timed captions in the itsends clipping style (connector/clip-render.py, scripts/render-interview-clips.py):

- rows of at most 4 words / 22 characters; a new row after a pause > 1.2 s, a new speaker line or a sentence end;
- the word being spoken is lit (orange), words already said are cream, words still to come are 50 % cream;
- heavy rounded type with a dark outline + shadow, one centred row;
- placed in the SAFE BAND: bottom of the row at 78 % of the height in 9:16 (y 1500 of 1920, like itsends interview clips),
  above the platform's own caption / username / music area and left of nothing (the right-hand button column starts
  lower and further right). Feature shots keep their own text out of this band (kit.ZONES, checked by qa_film.py).

Display words: the script is spelled for the voice ("Social layer", "thirty-three"); captions show the brand and
digits ("itsends", "33"), the comment keyword in CAPS, plus any spec["caption_subs"] {"spoken phrase": "display"}.
"""
import json, re
from functools import lru_cache
from PIL import Image, ImageDraw
import os
from pathlib import Path
from PIL import ImageFont
W,H,WIDE=1080,1920,False
ZONES={"caption_bottom":.78}
def font(kind,size):
    paths=[os.environ.get("ITSENDS_MOTION_FONT"),os.environ.get("CONTENT_MACHINE_CAPTION_FONT"),"/System/Library/Fonts/SFNSRounded.ttf","/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf","C:/Windows/Fonts/arialbd.ttf"]
    for path in paths:
        if path and Path(path).is_file():
            f=ImageFont.truetype(path,max(6,int(size)))
            try:f.set_variation_by_name("Heavy")
            except (AttributeError,ValueError,OSError):pass
            return f
    raise RuntimeError("Configure a local caption font")
def fit(s,size,kind,maxw):
    return min(size,max(8,size*maxw/max(1,font(kind,size).getlength(s))))

ACTIVE, SAID, BASE = (255, 166, 64), (237, 230, 218), (237, 230, 218)
OUTLINE = (11, 10, 9)
SIZE = 62 if not WIDE else 58
MAX_WORDS, MAX_CHARS, MAX_GAP = 4, 22, 1.2

NUM = {w: i for i, w in enumerate('zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen '
                                   'fifteen sixteen seventeen eighteen nineteen'.split())}
NUM.update({w: 10 * (i + 2) for i, w in enumerate('twenty thirty forty fifty sixty seventy eighty ninety'.split())})


def norm(w): return re.sub(r'[^a-z0-9]', '', w.lower())


def _num_value(tokens):
    """['sixty-two', 'thousand'] -> 62000; None if not a number phrase."""
    total, cur = 0, 0
    for t in tokens:
        for part in re.sub(r'[^a-z\-]', '', t.lower()).split('-'):
            if part in NUM: cur += NUM[part]
            elif part == 'hundred': cur = max(cur, 1) * 100
            elif part == 'thousand': total += max(cur, 1) * 1000; cur = 0
            else: return None
    return total + cur


def display(words, keyword=None, subs=None):
    """[{w,start,end}] spoken -> [{w,start,end}] shown (phrases merged, numbers as digits, keyword in caps)."""
    rules = [(k.lower().split(), v) for k, v in (subs or {}).items()]
    rules.sort(key=lambda r:-len(r[0]))
    out, i = [], 0
    while i < len(words):
        for pat, rep in rules:                         # phrase substitutions (longest listed first)
            seg = words[i:i + len(pat)]
            if len(seg) == len(pat) and [norm(w['w']) for w in seg] == [norm(p) for p in pat]:
                tail = re.sub(r'^.*?([.,!?:;…]*)$', r'\1', seg[-1]['w'])
                out.append(dict(w=rep + tail, start=seg[0]['start'], end=seg[-1]['end'])); i += len(pat); break
        else:
            j = i                                      # number words -> digits (>= 10, or after "level"/"prestige")
            while j < len(words) and re.fullmatch(r'[a-z\-]+', re.sub(r'[.,!?:;…]+$', '', words[j]['w'].lower())) \
                    and _num_value([words[j]['w']]) is not None and (j == i or not re.search(r'[.,!?:;…]$', words[j - 1]['w'])):
                j += 1
            v = _num_value([w['w'] for w in words[i:j]]) if j > i else None
            prev = norm(out[-1]['w']) if out else ''
            if v is not None and (v >= 10 or prev in ('level', 'prestige')):
                tail = re.sub(r'^.*?([.,!?:;…]*)$', r'\1', words[j - 1]['w'])
                out.append(dict(w=(f'{v:,}' if v >= 10000 else str(v)) + tail, start=words[i]['start'], end=words[j - 1]['end'])); i = j
            else:
                w = dict(words[i])
                if keyword and norm(w['w']) == keyword.lower(): w['w'] = re.sub(r'[A-Za-z]+', keyword.upper(), w['w'], count=1)
                out.append(w); i += 1
    return out


def rows(lines, keyword=None, subs=None, keyword_ids=()):
    """words.json lines -> caption rows [{start, end, words:[{w,start,end}]}]; the keyword is capitalised only in the
    CTA lines (keyword_ids), elsewhere it is an ordinary word."""
    out = []
    for ln in lines:
        ws=[dict(w,speaker=ln.get('speaker')) for w in display(ln['words'],keyword if ln['id'] in keyword_ids else None,subs)];row=[]
        for w in ws:
            if row and (len(row) >= MAX_WORDS or len(' '.join(x['w'] for x in row + [w])) > MAX_CHARS
                        or w['start'] - row[-1]['end'] > MAX_GAP or re.search(r'[.!?…:]$', row[-1]['w'])):          # a signpost "Here's what you get:" gets its own row
                out.append(row); row = []
            row.append(w)
        if row: out.append(row)
    res = []
    for k, r in enumerate(out):
        nxt = out[k + 1][0]['start'] if k + 1 < len(out) else 1e9
        end = r[-1]['end'] + .12
        if nxt - end < .35: end = nxt - .02            # no flicker between close rows
        res.append(dict(start=r[0]['start']-.04,end=end,words=r,speaker=r[0].get('speaker')))
    return res


class Captions:
    def __init__(self, build_dir, spec):
        f = build_dir / 'words.json'
        cta = spec.get('cta', {})
        self.rows = rows(json.loads(f.read_text()), cta.get('keyword'), spec.get('caption_subs'),
                         set(cta.get('keyword_lines', {}))) if f.exists() else []

    def draw(self, img, t):
        r = next((r for r in self.rows if r['start'] <= t < r['end']), None)
        if not r: return
        draw_row(img, r['words'], t)


@lru_cache(None)
def _font(size): return font('round-heavy', size)


def draw_row(img, words, t, accent=None):
    global W,H,WIDE
    W,H=img.size;WIDE=W>H
    s = ' '.join(w['w'] for w in words)
    size = fit(s, (58 if WIDE else SIZE) * W / (1080 if not WIDE else 1920), 'round-heavy', W * (.78 if not WIDE else .6))
    f = _font(int(size)); space = f.getlength(' ')
    widths = [f.getlength(w['w']) for w in words]; total = sum(widths) + space * (len(words) - 1)
    base_y = ZONES['caption_bottom'] * H                # bottom of the row
    pad = int(size * .3)
    lay = Image.new('RGBA', (int(total + 4 * pad), int(size * 1.6 + 2 * pad)), (0, 0, 0, 0)); d = ImageDraw.Draw(lay)
    x = 2 * pad; y = pad + size * 1.1                   # baseline inside the layer
    st = max(3, int(size * .08))
    active = max((k for k, w in enumerate(words) if w['start'] <= t), default=-1)
    for k, w in enumerate(words):                       # each word on its own layer: shadow, outline, fill
        a = 255 if k <= active else 128                 # words still to come at 50 %, outline included (like ASS \alpha)
        wl = Image.new('RGBA', lay.size, (0, 0, 0, 0)); wd = ImageDraw.Draw(wl)
        wd.text((x + st * .6, y + st * .6), w['w'], font=f, fill=(0, 0, 0, 120), anchor='ls', stroke_width=st, stroke_fill=(0, 0, 0, 120))
        wd.text((x, y), w['w'], font=f, fill=OUTLINE + (255,), anchor='ls', stroke_width=st, stroke_fill=OUTLINE + (255,))
        wd.text((x, y), w['w'], font=f, fill=((accent or ACTIVE) if k == active else SAID) + (255,), anchor='ls')
        if a < 255: wl.putalpha(wl.getchannel('A').point(lambda v: v * a // 255))
        lay.alpha_composite(wl)
        x += widths[k] + space
    ox = int(W / 2 - lay.width / 2); oy = int(base_y - y - size * .25)
    if img.mode == 'RGB': img.paste(lay, (ox, oy), lay)
    else: img.alpha_composite(lay, (max(0, ox), max(0, oy)))


def ass_captions(c,W,H,family):
    """Clip and film captions share display, row segmentation, opacity and safe baseline."""
    style=c.get('style',{});size=max(30,min(100,int(style.get('captionSize',62 if H>W else 58))))
    accent=style.get('accent','#ffa640');base=style.get('captionColor','#ede6da')
    color=lambda v,f: v if isinstance(v,str) and re.fullmatch(r'#[0-9a-fA-F]{6}',v) else f
    accent=color(accent,'#ffa640');base=color(base,'#ede6da')
    ass_color=lambda v:'&H'+v[5:7]+v[3:5]+v[1:3]+'&'
    def stamp(v):
        n=max(0,round(v*100));return f'{n//360000}:{n//6000%60:02}:{n//100%60:02}.{n%100:02}'
    def clean(v):return str(v).replace('\\','').replace('{','').replace('}','').replace('\n',' ')
    duration=c['end']-c['start'];words=[]
    for w in c['words']:
        if w['end']>c['start'] and w['start']<c['end']:
            words.append(dict(w,w=w.get('word',w.get('w','')),start=max(0,w['start']-c['start']),end=min(duration,w['end']-c['start'])))
    lines=[]
    for w in words:
        if not lines or lines[-1].get('speaker')!=w.get('speaker'):
            lines.append(dict(id=str(len(lines)),speaker=w.get('speaker'),words=[]))
        lines[-1]['words'].append(w)
    grouped=rows(lines,subs=c.get('caption_subs'))
    family=str(family).replace(',','').replace('\n','')
    header=f'[Script Info]\nScriptType: v4.00+\nPlayResX: {W}\nPlayResY: {H}\nWrapStyle: 2\nScaledBorderAndShadow: yes\n\n[V4+ Styles]\nFormat: Name,Fontname,Fontsize,PrimaryColour,SecondaryColour,OutlineColour,BackColour,Bold,Italic,Underline,StrikeOut,ScaleX,ScaleY,Spacing,Angle,BorderStyle,Outline,Shadow,Alignment,MarginL,MarginR,MarginV,Encoding\nStyle: Caption,{family},{size},{ass_color(base)},&H00FFFFFF,&H0015100B,&H80000000,-1,0,0,0,100,100,0,0,1,5,3,2,80,80,80,1\n\n[Events]\nFormat: Layer,Start,End,Style,Name,MarginL,MarginR,MarginV,Effect,Text\n'
    events=[]
    for row in grouped:
        for i,w in enumerate(row['words']):
            end=min(duration,row['words'][i+1]['start'] if i+1<len(row['words']) else row['end'])
            content=' '.join('{\\1c'+ass_color(accent if j==i else base)+'\\alpha&H'+('80' if j>i else '00')+'&}'+clean(x['w']) for j,x in enumerate(row['words']))
            events.append(f'Dialogue: 0,{stamp(max(0,w["start"]-.04))},{stamp(end)},Caption,,0,0,0,,{{\\pos({W//2},{round(H*.78)})}}'+content)
    return header+'\n'.join(events)+'\n',[dict(w,word=w['w']) for w in words]
