"""Local clip drafts. Word times are measured ASR times, never uniform guesses.
Style/intervals remain editable in render-recipe.json. No publishing or downloads.
"""
import json, sys, subprocess, math, textwrap, re
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageOps

from steady_picture import ONE_GRAPH, picture, sound

recipe_file, work = Path(sys.argv[1]), Path(sys.argv[2])
r = json.loads(recipe_file.read_text()); render = r['render']; m = render['manifest']
ffmpeg, font = render['ffmpeg'], render['font']; family = ImageFont.truetype(font, 24).getname()[0].replace(',', '')
recording = Path(render['recording']); work.mkdir(parents=True, exist_ok=True)
def escape_path(v): return str(v).replace('\\', '/').replace(':', '\\:').replace("'", "'\\\\\\''")
def color(v, fallback): return v if isinstance(v,str) and re.fullmatch(r'#[0-9a-fA-F]{6}',v) else fallback
def ass_color(v): return '&H'+v[5:7]+v[3:5]+v[1:3]+'&'
def timestamp(v):
 n=max(0,round(v*100)); return f'{n//360000}:{n//6000%60:02}:{n//100%60:02}.{n%100:02}'
def clean(v): return str(v).replace('\\','').replace('{','').replace('}','').replace('\n',' ')
def captions(c,W,H):
 from captions import ass_captions
 return ass_captions(c,W,H,family)

def background(c,W,H,tiles):
 s=c.get('style',{}); variant=int(s.get('variant',0)) if s.get('palette','varied')=='varied' else {'ember':0,'teal':1,'violet':2,'midnight':3}.get(s.get('palette'),0)
 palettes=[([77,35,10],[4,28,20]),([6,50,43],[30,21,54]),([47,21,61],[45,28,12]),([18,33,59],[14,34,26])]; a,b=palettes[variant%4]
 y,x=np.mgrid[0:H,0:W]; arr=np.zeros((H,W,3))+[9,12,11]; arr+=np.exp(-((x/W-.18)**2+(y/H-.15)**2)*4)[:,:,None]*a; arr+=np.exp(-((x/W-.8)**2+(y/H-.9)**2)*4)[:,:,None]*b
 image=Image.fromarray(np.uint8(np.clip(arr,0,255)))
 if render.get('backgroundImage'):
  with Image.open(render['backgroundImage']) as src: image=ImageOps.fit(src.convert('RGB'),(W,H))
 draw=ImageDraw.Draw(image); titlefont=ImageFont.truetype(font,52 if H>W else 56); small=ImageFont.truetype(font,26)
 if s.get('brand'): draw.text((W//2,40),str(s['brand'])[:70],font=small,fill=color(s.get('accent'),'#f58a22'),anchor='mt')
 for i,line in enumerate(textwrap.wrap(c['title'],width=28 if H>W else 52)[:3]): draw.text((W//2,92+i*65),line,font=titlefont,fill='#f2e9d8',anchor='mt')
 for t in tiles:
  if t.get('name'): draw.text((t['x']+18,t['y']+t['h']+8),str(t['name'])[:50],font=small,fill='#f2e9d8')
 return image
def badge(plan,W,H,place):
 """The optional itsends.app badge: the mascot and the address on a dark glass pill, drawn at 3x and scaled down.
 Height follows the placement width; the pill is as wide as its text needs."""
 k=3; bh=max(36,int(place['w']*W/3.3)); H3=bh*k; f=ImageFont.truetype(font,int(H3*.42)); text=plan.get('text','itsends.app')
 size=H3*.74; sc=size/88; cx=H3*.56; tx=cx+size*.6; probe=ImageDraw.Draw(Image.new('RGBA',(1,1)))
 bw3=int(tx+probe.textlength(text,font=f)+H3*.42); op=place.get('opacity',.92)
 img=Image.new('RGBA',(bw3,H3),(0,0,0,0)); d=ImageDraw.Draw(img)
 d.rounded_rectangle((0,0,bw3-1,H3-1),radius=H3//2,fill=(20,17,14,int(210*op)),outline=(247,239,223,int(80*op)),width=max(2,k))
 # Mascot body with a warm top-to-bottom gradient, then its two eyes.
 pts=[(cx+x*sc,H3/2+y*sc) for x,y in plan['mascot']]; mask=Image.new('L',img.size,0); ImageDraw.Draw(mask).polygon(pts,fill=255)
 grad=Image.new('RGBA',img.size); gd=ImageDraw.Draw(grad)
 for yy in range(H3): t=yy/max(1,H3-1); gd.line((0,yy,bw3,yy),fill=(255,int(207-(207-70)*t),int(107-(107-27)*t),255))
 img.paste(grad,(0,0),mask); d=ImageDraw.Draw(img)
 for ex,ey in ((5.1,-0.1),(18.4,-2.4)): d.ellipse((cx+(ex-4.1)*sc,H3/2+(ey-8.2)*sc,cx+(ex+4.1)*sc,H3/2+(ey+8.2)*sc),fill=(43,22,9,255))
 d.text((tx,H3/2),text,font=f,fill=(247,239,223,int(255*op)),anchor='lm')
 return img.resize((max(1,bw3//k),bh),Image.LANCZOS)
def file_for(track):
 e=next(e for e in m['exports'] if e['trackIds']==[track['id']]); f=recording/e['file']; real=f.resolve()
 if not real.is_relative_to(recording.resolve()) or not real.is_file(): raise ValueError('Source file escapes recording')
 return real
def has_film(track): return any(e['trackIds']==[track['id']] for e in m['exports'])
total=len(r['clips'])*2; done=0
for c in r['clips']:
 if not (0<=c['start']<c['end']<=m['durationMs']/1000+.1) or c['end']-c['start']>140: raise ValueError('Invalid source interval')
 c['files']={}; c['wordsFile']=str((work/(c['slug']+'.words.json')).resolve())
 for fmt,W,H in [('9x16',1080,1920),('16x9',1920,1080)]:
  output=work/(c['slug']+'_'+fmt+'.mp4'); c['files'][fmt]=str(output.resolve()); caption_file=work/(c['slug']+'_'+fmt+'.ass'); ass,words=captions(c,W,H); caption_file.write_text(ass)
  (work/(c['slug']+'.words.json')).write_text(json.dumps({'schemaVersion':1,'wordTimestamps':True,'timebase':'clip-seconds','sourceStart':c['start'],'sourceEnd':c['end'],'words':words,'fillerCutting':False},indent=2))
  videos=[]
  if r['mode'] in ('reaction','demo'):
   source=next(t for t in m['tracks'] if t['id']=='source_video'); camera=next((t for t in m['tracks'] if t['id']=='camera' and has_film(t)),None)
   # A product demo can be a voice-over with no camera (studio-recorder.js, delivery.voiceOver).
   if camera is None and r['mode']!='demo': raise ValueError('The camera track is missing.')
   videos=[(source,'Source')]+([(camera,r['participants'][0]['name'])] if camera else [])
  else:
   for p in r['participants']:
    t=next(t for t in m['tracks'] if t['kind']=='video' and (t['id']=='camera' if p['role']=='host' else t.get('participantId')==p['id'])); videos.append((t,p['name']))
  if len(videos)>4: raise ValueError('Automatic renderer supports up to four camera tiles; use a custom recipe/renderer for larger calls.')
  tiles=[]
  device=(m.get('delivery') or {}).get('device') or {}
  tall=r['mode']=='demo' and (device.get('height') or 0)>(device.get('width') or 0)
  if tall and H>W: tiles=[dict(x=40,y=250,w=700,h=1150,name=videos[0][1]),dict(x=740,y=1060,w=300,h=226,name=videos[-1][1])][:len(videos)]  # a phone or tablet demo: tall screen, camera beside it
  elif tall: tiles=[dict(x=460,y=60,w=1000,h=740,name=videos[0][1]),dict(x=W-370,y=560,w=320,h=240,name=videos[-1][1])][:len(videos)]
  elif r['mode']=='demo' and H<W: tiles=[dict(x=30,y=150,w=W-60,h=720,name=videos[0][1]),dict(x=W-370,y=610,w=320,h=240,name=videos[-1][1])][:len(videos)]
  elif r['mode']=='reaction' and H<W: tiles=[dict(x=20,y=240,w=1380,h=776,name=videos[0][1]),dict(x=1430,y=360,w=460,h=400,name=videos[1][1])]
  else:
   cols=1 if H>W or len(videos)==1 else 2; rows=math.ceil(len(videos)/cols); tw=(W-60-(cols-1)*20)//cols; th=min(int(tw*9/16),(H-550)//rows-45)
   tiles=[dict(x=30+(i%cols)*(tw+20),y=310+(i//cols)*(th+45),w=tw//2*2,h=th//2*2,name=name) for i,(_,name) in enumerate(videos)]
  bg=work/(c['slug']+'_'+fmt+'.png'); background(c,W,H,tiles).save(bg)
  command=[ffmpeg,'-hide_banner','-loglevel','error','-y']; filters=[]; audios=[]; duration=c['end']-c['start']
  for i,(track,name) in enumerate(videos):
   offset=(track.get('offsetMs') or 0)/1000; command+=[*ONE_GRAPH,'-ss',str(max(0,c['start']-offset)),'-i',str(file_for(track))]; t=tiles[i]; delay=max(0,offset-c['start']); filters.append(f'[{i}:v]{picture(t["w"],t["h"],"0x101610",delay,track.get("mirrored") is True)}[v{i}]')
  tracks=[t for t in m['tracks'] if t['kind']=='audio' and (t['id']=='microphone' or t.get('participantId') or r['mode'] in ('reaction','demo') and t['id']=='source_audio')]
  # A guest who was never heard has a place in the list, but no film of it: the clip is made without that voice.
  tracks=[t for t in tracks if has_film(t)]
  for track in tracks:
   i=len(videos)+len(audios); offset=(track.get('offsetMs') or 0)/1000; command+=['-ss',str(max(0,c['start']-offset)),'-i',str(file_for(track))]; filters.append(f'[{i}:a]{sound(max(0,offset-c["start"]))}[a{len(audios)}]'); audios.append(f'[a{len(audios)}]')
  command+=['-framerate','30','-loop','1','-i',str(bg)]; filters.append(f'[{len(videos)+len(audios)}:v]format=yuv420p[bg]'); prior='bg'
  # The background runs on, so a film that ends early holds its last picture and the clip keeps its length (-t below ends it).
  for i,t in enumerate(tiles): filters.append(f'[{prior}][v{i}]overlay={t["x"]}:{t["y"]}:eof_action=repeat[p{i}]'); prior=f'p{i}'
  mark=(render.get('watermark') or {}); place=(mark.get('placements') or {}).get(fmt)
  filters.append(f"[{prior}]ass='{escape_path(caption_file)}':fontsdir='{escape_path(Path(font).parent)}'["+('cap' if place else 'out')+"]")
  if place:
   # Optional itsends.app badge, last, so captions never cover it. Placement comes from watermark.cjs.
   mark_png=work/(c['slug']+'_'+fmt+'_badge.png'); mark_img=badge(mark,W,H,place); mark_img.save(mark_png); mx=max(round(W*.03),min(round(place['x']*W),W-mark_img.width-round(W*.03)))
   command+=['-framerate','30','-loop','1','-i',str(mark_png)]; filters.append(f'[{len(videos)+len(audios)+1}:v]format=rgba[mark]'); filters.append(f"[cap][mark]overlay={mx}:{round(place['y']*H)}:shortest=1[out]")
  filters.append(''.join(audios)+f'amix=inputs={len(audios)}:duration=longest:normalize=1,loudnorm=I=-16:TP=-1.5:LRA=11[a]')
  command+=['-filter_complex_threads','2','-filter_complex',';'.join(filters),'-map','[out]','-map','[a]','-t',str(duration),'-c:v','libx264','-threads','4','-preset','fast','-crf','20','-maxrate','12M','-bufsize','24M','-pix_fmt','yuv420p','-c:a','aac','-b:a','192k','-ar','48000','-movflags','+faststart',str(output)]
  # A failed render never leaves a file that a retry treats as complete.
  # A render that stops making progress (4 Dec 2026: an encoder waiting forever on a track that ended early) is stopped
  # instead of hanging the clip job; -maxrate keeps every clip a normal size (at most 12 Mbit/s, ~1.5 MB per second).
  try: subprocess.run(command,check=True,timeout=max(300,duration*20))
  except BaseException:
   output.unlink(missing_ok=True); raise
  done+=1; print(f'CLIP_PROGRESS {done}/{total}',flush=True)
recipe_file.write_text(json.dumps(r,indent=2))
