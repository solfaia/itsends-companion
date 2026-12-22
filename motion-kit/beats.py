"""Word anchors: tie what happens in a feature shot to the exact word that is spoken (from words.json).

In a film spec, any shot parameter can be an anchor instead of a number of seconds:
  "@c4:Ember"          the moment "Ember" starts in line c4          "@c4:Ember#2"   its 2nd occurrence
  "@c4:Ember.end"      when that word ends                           "@c4.start" / "@c4.end"  the line's start / end
  (an anchor always has ":word" or ".start"/".end", so handles like "@sam23" stay plain text)
  "@c4:Ember|-0.2"     with an offset in seconds
Lists may mix anchors, numbers and null (null = spread evenly between its neighbours), e.g. an evolution:
  "at": ["@look:cub", "@c4:three", "@c4:five", "@c4:ten", "@c5:twenty", "@c6:twenty-eight"]

explainer.py turns anchors into the shot's own clock (the time the shot has actually been on screen) and castfilm.py
keeps the presenters off screen around every anchor (PROTECT seconds), so the viewer always sees the change while
the word is said, and the feature never "plays on in the background" during a cutaway.
"""
import json, re
from pathlib import Path

PROTECT = (.35, 1.0)        # feature stays on screen this long before / after each anchor


def norm(w): return re.sub(r'[^a-z0-9]', '', w.lower())


class Beats:
    def __init__(self, build_dir):
        B = Path(build_dir)
        f = B / 'words.json'
        self.lines = {l['id']: l for l in json.loads(f.read_text())} if f.exists() else {}
        if not self.lines and (B / 'caption-cues.json').exists():          # fallback: line times only
            self.lines = {c['id']: dict(c, words=[]) for c in json.loads((B / 'caption-cues.json').read_text())}

    def at(self, ref):
        m = re.fullmatch(r'@([^:|.]+)(\.end|\.start)?(?::([^|#]+?))?(?:#(\d+))?(\.end)?(?:\|([+-]?[\d.]+))?', ref.strip())
        if not m: raise ValueError(f'bad anchor {ref!r}')
        cid, line_end, word, nth, word_end, off = m.groups()
        ln = self.lines.get(cid)
        if ln is None: raise KeyError(f'anchor {ref!r}: no line {cid!r} in words.json')
        off = float(off or 0)
        if not word: return (ln['end'] if line_end == '.end' else ln['start']) + off
        hits = [w for w in ln['words'] if norm(w['w']) == norm(word)]
        if not hits: raise KeyError(f'anchor {ref!r}: "{word}" is not in line {cid}: {" ".join(w["w"] for w in ln["words"])}')
        if int(nth or 1)>len(hits):raise KeyError('Anchor occurrence is missing: '+ref)
        w=hits[int(nth or 1)-1]
        if w.get('timing')=='interpolated':raise ValueError('Keyed word needs reviewed measured alignment: '+ref)
        return (w['end'] if word_end else w['start']) + off


def is_anchor(v):
    return isinstance(v, str) and bool(re.fullmatch(r'@[^:|.\s]+(?:\.start|\.end|:[^|#\s]+?(?:#\d+)?(?:\.end)?)(?:\|[+-]?[\d.]+)?', v.strip()))


def anchors_in(p):
    """all anchor strings in a shot's parameters"""
    out = []
    for v in p.values():
        if is_anchor(v): out.append(v)
        elif isinstance(v, list): out += [x for x in v if is_anchor(x)]
    return out
