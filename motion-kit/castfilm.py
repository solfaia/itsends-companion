"""Compile directions onto phrase boundaries, preserving anchors and emotional beats."""
import re, json
from beats import Beats, anchors_in, PROTECT
MIN_APP,MIN_CHAR=2.,.8

def boundaries(lines,duration):
    words=sorted([dict(w,line=l['id']) for l in lines for w in l['words']],key=lambda w:w['start'])
    result=[0.,duration]
    for a,b in zip(words,words[1:]):
        gap=b['start']-a['end']
        if gap>.04 and (a['line']!=b['line'] or re.search(r'[.!?…,:;]$',a['w']) or gap>=.22):result.append(a['end']+min(.12,gap/2))
    if words and duration-words[-1]['end']>.1:result.append(words[-1]['end']+.1)
    return sorted(set(round(t,4) for t in result))

def compile_timeline(spec,lines,duration,build):
    bounds=boundaries(lines,duration);at={l['id']:l for l in lines};cues=[c for c in spec['cues'] if not c.get('with_prev')]
    beat=Beats(build);anchors=[]
    for i,sh in enumerate(spec['shots']):
        for ref in anchors_in(sh):anchors.append((i,beat.at(ref)))
    protected=[(t-PROTECT[0],t+PROTECT[1]) for _,t in anchors]
    nearest=lambda t,lo=0,hi=duration:min((x for x in bounds if lo-.0001<=x<=hi+.0001),key=lambda x:abs(x-t),default=None)
    features=[dict(start=0.,shot=0)]
    for c in cues:
        shot=c.get('shot',1)-1
        if shot!=features[-1]['shot']:
            t=nearest(at[c['id']]['start']-.15)
            if t is not None and t>features[-1]['start']:features.append(dict(start=t,shot=shot))
    for i,f in enumerate(features):f['end']=features[i+1]['start'] if i+1<len(features) else duration
    presenters=[]
    for i,c in enumerate(cues):
        if not c.get('cam'):continue
        line=at[c['id']];a=nearest(line['start']-.15);z=nearest(at[cues[i+1]['id']]['start']-.15) if i+1<len(cues) else nearest(line['end']+.1)
        if a is None or z is None or z<=a:continue
        direction=c['cam'][0];desired=a+(z-a)*direction.get('until',1)
        candidates=[b for b in bounds if b-a>=MIN_CHAR-.0001 and b<=z+.0001]
        end=min(candidates,key=lambda t:abs(t-desired),default=None)
        if end is None:
            if c.get('keep'):raise ValueError('Protected feeling too short: '+c['id'])
            continue
        if c.get('keep'):end=z
        if any(a<q and end>p for p,q in protected):
            if c.get('keep'):raise ValueError('Protected feeling conflicts with keyed feature: '+c['id'])
            pieces=[(a,end)]
            for p,q in protected:
                pieces=[v for x,y in pieces for v in ([(x,y)] if y<=p or x>=q else [(x,min(y,p)),(max(x,q),y)]) if v[1]>v[0]]
            options=[]
            for p,q in pieces:
                na=nearest(p,p,q);nb=nearest(q,p,q)
                if na is not None and nb is not None and nb-na>=MIN_CHAR:options.append((na,nb))
            if not options:continue
            a,end=max(options,key=lambda v:v[1]-v[0])
        presenters.append(dict(start=a,end=end,kind='presenter',cue=c['id'],who=direction.get('who',c['speaker']),camera=direction.get('camera','medium'),direction=direction,keep=c.get('keep',False)))
    def assemble():
        points=sorted(set([0.,duration]+[x for s in presenters for x in (s['start'],s['end'])]+[f['start'] for f in features]))
        out=[]
        for a,b in zip(points,points[1:]):
            if b-a<.0001:continue
            presenter=next((s for s in presenters if s['start']<=a+.0001 and s['end']>=b-.0001),None)
            f=next(f for f in features if f['start']<=a+.0001 and f['end']>=b-.0001)
            sg=dict(presenter,start=a,end=b) if presenter else dict(start=a,end=b,kind='feature',shot=f['shot'])
            # A feature change covered by a face does not force a camera cut.
            same=out and out[-1]['kind']==sg['kind'] and (out[-1].get('cue')==sg.get('cue') if presenter else out[-1].get('shot')==sg.get('shot'))
            if same:out[-1]['end']=b
            else:out.append(sg)
        return out
    for _ in range(len(presenters)+1):
        timeline=assemble();short=next((s for s in timeline if s['kind']=='feature' and s['end']-s['start']<MIN_APP-.0001),None)
        if short is None:break
        adjacent=[s for s in presenters if not s['keep'] and (abs(s['end']-short['start'])<.001 or abs(s['start']-short['end'])<.001)]
        if not adjacent:raise ValueError('A feature scene has less than two seconds. Rewrite or move a protected beat: '+str(short))
        presenters.remove(min(adjacent,key=lambda s:s['end']-s['start']))
    timeline=assemble()
    for shot,t in anchors:
        if not any(s['kind']=='feature' and s['shot']==shot and s['start']<=max(0,t-PROTECT[0]) and s['end']>=min(duration,t+PROTECT[1]) for s in timeline):raise ValueError('Keyed feature lacks visible protected window: '+str((shot,t)))
    for s in timeline:
        if s['kind']=='presenter' and s['end']-s['start']<MIN_CHAR-.0001:raise ValueError('Presenter scene is too short')
    return dict(segments=timeline,boundaries=bounds,anchors=anchors,duration=duration)

def visible_clock(timeline,shot,t):
    return sum(max(0,min(s['end'],t)-s['start']) for s in timeline['segments'] if s['kind']=='feature' and s['shot']==shot and s['start']<t)
