"""The final film and storyboard share exactly the same scene renderer."""
import json,math,wave
from pathlib import Path
import numpy as np
from PIL import Image
import kit,sets,acting,mouthkit
from character import character
from castfilm import visible_clock
from beats import Beats,is_anchor
from explainer import feature,TEXT_LOG
import sys
sys.path.insert(0,str(Path(__file__).resolve().parent.parent))
import captions
class Film:
    def __init__(self,build):
        self.B=Path(build);self.spec=json.loads((self.B/'story.json').read_text());self.timeline=json.loads((self.B/'timeline.json').read_text());self.words=json.loads((self.B/'words.json').read_text());self.duration=self.timeline['duration'];self.beats=Beats(self.B)
        self.rows=captions.rows(self.words,self.spec.get('cta',{}).get('keyword'),self.spec.get('caption_subs'),set(self.spec.get('cta',{}).get('keyword_lines',{})))
        self.mouth=mouthkit.Track(self.B,loud=self.loud,length=self.duration+2)
        self.micro={who:acting.Micro(sum(map(ord,self.spec['characters'][who]['name'])),self.duration+2,[l['start'] for l in self.words if l['speaker']==who]) for who in ('him','her')}
        import soundfile as sf
        audio,self.sr=sf.read(self.B/'narration.wav');self.audio=audio.mean(axis=1) if audio.ndim>1 else audio
        hop=max(1,int(self.sr*.01));self.energy=np.array([np.sqrt(np.mean(self.audio[i:i+hop]**2)) for i in range(0,len(self.audio),hop)]);self.energy/=max(.001,np.percentile(self.energy,95));self.nods=np.convolve(self.energy,np.ones(61)/61,mode='same')
    def loud(self,t):
        if not hasattr(self,'energy'):return .5
        return float(np.clip(self.energy[min(len(self.energy)-1,max(0,int(t*100)))],0,1))
    def shot(self,index):
        out={}
        for k,v in self.spec['shots'][index].items():
            convert=lambda x:visible_clock(self.timeline,index,self.beats.at(x)) if is_anchor(x) else x
            if isinstance(v,list) and any(is_anchor(x) for x in v):
                xs=[convert(x) for x in v];known=[(i,x) for i,x in enumerate(xs) if x is not None]
                for j,x in enumerate(xs):
                    if x is None:
                        lo=max((p for p in known if p[0]<j),default=None);hi=min((p for p in known if p[0]>j),default=None)
                        if not lo or not hi:raise ValueError('Null anchor needs known neighbours')
                        xs[j]=lo[1]+(hi[1]-lo[1])*(j-lo[0])/(hi[0]-lo[0])
                out[k]=xs
            else:out[k]=convert(v)
        return out
    def frame(self,t):
        TEXT_LOG.clear();W,H=kit.W,kit.H;img=kit.backdrop('hero').copy();sg=next(s for s in self.timeline['segments'] if s['start']<=t<s['end']+.00001)
        if sg['kind']=='feature':feature(img,self.shot(sg['shot']),visible_clock(self.timeline,sg['shot'],t),self.spec['brand'],self.B,self.spec.get('cta',{}),self.spec['ctaMode'])
        else:
            who=sg['who'];direction=sg['direction'];perf=direction.get('perf',[[0,'curious'],[.8,'warm']]);local=t-sg['start'];expr=acting.face_at(perf,local,t,self.micro[who],self.loud(t),any(l['speaker']==who and l['start']<=t<=l['end'] for l in self.words));expr['vis']=self.mouth.at(who,t,smile=expr.get('smile',0),mouth_o=expr.get('mouth_o',0));phase=sum(map(ord,self.spec['characters'][who]['name']))*.01
            expr['tilt']=.6*math.sin(t*.65+phase);expr['head_dy']=1.2*math.sin(t*.8+phase)+float(self.nods[min(len(self.nods)-1,int(t*100))])*1.8
            poses=direction.get('pose',['talk','point',.3]);f=lambda im,x,y,scale:character(im,x,y,scale,pose=poses[0],pose_to=poses[1],pose_t=kit.smooth((local/max(.1,sg['end']-sg['start'])-poses[2])/.3),spec=self.spec['characters'][who],**expr)
            settings=self.spec['sets'][who];clutter=1-min(1,t/max(1,self.duration))
            sets.shoot_spec(img,settings,sg['camera'],min(1,local/3),who=f,clutter=clutter)
        import hooks
        img=hooks.visual(img,t,self.spec.get('hook'),W,H)
        row=next((r for r in self.rows if r['start']<=t<r['end']),None)
        if row:
            who=row.get('speaker');col=self.spec['characters'].get(who,{}).get('caption_colour',self.spec['brand'].get('accent','#FFA640'));captions.draw_row(img,row['words'],t,accent=tuple(int(col[i:i+2],16) for i in (1,3,5)))
        return img
