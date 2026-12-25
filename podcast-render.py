"""Deterministic local long-form edit from an explicit source-time recipe.
No AI, uploads, filler guessing or mutation of original tracks. Stdlib + FFmpeg.
"""
import json, sys, subprocess, math, re, html
from pathlib import Path
from steady_picture import ONE_GRAPH, picture, sound
p=json.loads(Path(sys.argv[1]).read_text());r=p['recipe'];m=p['manifest'];root=Path(p['recording']).resolve();out=Path(p['output']);ff=p['ffmpeg'];W,H=r['width'],r['height']
parts=out/'.segments';parts.mkdir();people=m['participants']
if not 1<=len(people)<=4:raise ValueError('One to four recorded participants supported')
def run(args):subprocess.run([ff,'-v','error','-nostdin','-n',*map(str,args)],check=True)
def file_for(track):
 export=next(e for e in m['exports'] if e['trackIds']==[track['id']]);path=(root/export['file']).resolve()
 if not path.is_relative_to(root) or not path.is_file():raise ValueError('Track leaves authorized recording')
 return path
videos=[];audios=[]
for person in people:
 for kind,target in [('video',videos),('audio',audios)]:
  track=next(t for t in m['tracks'] if t['kind']==kind and (t['id']==('camera' if kind=='video' else 'microphone') if person['role']=='host' else t.get('participantId')==person['id']))
  target.append((person,track,file_for(track)))
def escape_filter(value):return str(value).replace('\\','/').replace(':','\\:').replace("'", "'\\\\\\''")
def offset(track):return track.get('offsetMs',0)/1000+r['syncAdjustments'].get(track['id'],0)
segments=[];edit_map=[];cursor=0
for index,section in enumerate(r['sections']):
 duration=section['end']-section['start'];chosen=videos if r['layout']=='grid' else [v for v in videos if v[0]['id']==section['speakerId']]
 cols=1 if len(chosen)==1 else 2;rows=math.ceil(len(chosen)/cols);tw=(W//cols)//2*2;th=(H//rows)//2*2;args=[];filters=[];vnames=[];anames=[]
 for i,(person,track,file) in enumerate(chosen):
  delta=offset(track)-section['start'];args+=[*ONE_GRAPH,'-ss',max(0,-delta),'-i',file]
  # Laid over an empty place of the section's length: a film that ended before keeps its last picture, or stays empty.
  filt=f'[{i}:v]{picture(tw,th,"0x171b18",max(0,delta),track.get("mirrored") is True,":flags=lanczos")}[f{i}];color=c=0x171b18:s={tw}x{th}:r=30:d={duration},setsar=1[e{i}];[e{i}][f{i}]overlay=eof_action=repeat,trim=duration={duration}'
  if r['showNames'] and p.get('font'):
   name_file=parts/f'name-{i}.txt';name_file.write_text(str(person['name'])[:120]);filt+=f",drawtext=fontfile='{escape_filter(p['font'])}':textfile='{escape_filter(name_file)}':fontsize={max(16,W//60)}:fontcolor=0xfff3dc:box=1:boxcolor=0x171b18@0.85:boxborderw=10:x=20:y=h-55"
  filters.append(filt+f'[v{i}]');vnames.append(f'[v{i}]')
 if len(chosen)==1:filters.append(vnames[0]+'null[v]')
 else:
  layout='|'.join(f'{i%cols*tw}_{i//cols*th}' for i in range(len(chosen)));filters.append(''.join(vnames)+f'xstack=inputs={len(chosen)}:layout={layout}:fill=0x171b18,pad={W}:{H}:0:0:color=0x171b18[v]')
 for j,(_,track,file) in enumerate(audios):
  delta=offset(track)-section['start'];i=len(chosen)+j;args+=['-ss',max(0,-delta),'-i',file];filters.append(f'[{i}:a]{sound(max(0,delta))},atrim=duration={duration}[a{j}]');anames.append(f'[a{j}]')
 filters.append(''.join(anames)+f'amix=inputs={len(anames)}:duration=longest:normalize=0,alimiter=limit=0.95[a]')
 target=parts/f'part-{index:04d}.mov';run([*args,'-filter_complex',';'.join(filters),'-map','[v]','-map','[a]','-t',duration,'-c:v','libx264','-preset','veryfast','-crf','20','-pix_fmt','yuv420p','-c:a','pcm_s16le','-ar','48000','-video_track_timescale','90000',target]);segments.append(target);edit_map.append({'sourceStart':section['start'],'sourceEnd':section['end'],'outputStart':cursor,'outputEnd':cursor+duration,'speakerId':section['speakerId'],'chapterTitle':section['chapterTitle']});cursor+=duration
concat=parts/'concat.txt';concat.write_text(''.join("file '"+str(v).replace("'","'\\''")+"'\n" for v in segments))
def map_time(source):
 for item in edit_map:
  if item['sourceStart']<=source<item['sourceEnd']:return item['outputStart']+source-item['sourceStart']
 raise ValueError('A chapter marker falls inside removed content')
chapters=[{'seconds':map_time(c['sourceTime']),'title':c['title']} for c in r['chapters']] if r['chapters'] else [{'seconds':c['outputStart'],'title':c['chapterTitle']} for c in edit_map if c['chapterTitle']]
if not chapters or chapters[0]['seconds']!=0:chapters.insert(0,{'seconds':0,'title':r['title']})
if any(chapters[i]['seconds']<=chapters[i-1]['seconds'] for i in range(1,len(chapters))):raise ValueError('Chapter markers must follow the edited timeline')
def meta_escape(s):return str(s).replace('\\','\\\\').replace('=','\\=').replace(';','\\;').replace('#','\\#').replace('\n',' ')
metadata=parts/'chapters.ffmetadata';metadata.write_text(';FFMETADATA1\ntitle='+meta_escape(r['title'])+'\n'+''.join('[CHAPTER]\nTIMEBASE=1/1000\nSTART='+str(round(c['seconds']*1000))+'\nEND='+str(round((chapters[i+1]['seconds'] if i+1<len(chapters) else cursor)*1000))+'\ntitle='+meta_escape(c['title'])+'\n' for i,c in enumerate(chapters)))
master=out/'episode.mp4';run(['-f','concat','-safe','0','-i',concat,'-i',metadata,'-map','0:v','-map','0:a','-map_metadata','1','-map_chapters','1','-c:v','copy',*(['-af','loudnorm=I=-16:TP=-1.5:LRA=11'] if r['normalizeAudio'] else []),'-c:a','aac','-b:a','192k','-ar','48000','-movflags','+faststart',master])
audio=out/'episode.mp3';run(['-i',master,'-vn','-c:a','libmp3lame','-b:a','192k',audio])
def stamp(value,millis=False):
 n=round(value*(1000 if millis else 1));scale=1000 if millis else 1;h=n//(3600*scale);mi=n//(60*scale)%60;sec=n//scale%60
 return f'{h:02}:{mi:02}:{sec:02}'+(f',{n%1000:03}' if millis else '')
(out/'chapters.txt').write_text('\n'.join(stamp(c['seconds'])+' '+c['title'] for c in chapters)+'\n');(out/'chapters.json').write_text(json.dumps(chapters,indent=2));(out/'description.txt').write_text(r['description']+'\n\n'+(out/'chapters.txt').read_text());(out/'edit-map.json').write_text(json.dumps({'recordingId':m['takeId'],'sourceDuration':m['durationMs']/1000,'editedDuration':cursor,'sections':edit_map,'syncAdjustments':r['syncAdjustments'],'alignmentVerified':bool(m.get('sync',{}).get('alignmentVerified'))},indent=2))
outputs=[{'file':'episode.mp4','kind':'master_video'},{'file':'episode.mp3','kind':'master_audio'}];warnings=[]
if r.get('wordTranscriptPath'):
 doc=json.loads(Path(r['wordTranscriptPath']).read_text());words=doc.get('words') if isinstance(doc,dict) else None
 if not isinstance(doc,dict) or doc.get('wordTimestamps') is not True or doc.get('timebase')!='recording-seconds' or doc.get('recordingId',m['takeId'])!=m['takeId'] or not isinstance(words,list):raise ValueError('Measured recording-time word timestamps required')
 mapped=[]
 for word in words:
  if not isinstance(word.get('word'),str) or not isinstance(word.get('start'),(int,float)) or not isinstance(word.get('end'),(int,float)) or not math.isfinite(word['start']) or not math.isfinite(word['end']) or word['start']<0 or word['end']>m['durationMs']/1000+.01 or word['end']<=word['start']:raise ValueError('Invalid measured word timing')
  for section in edit_map:
   if word['start']>=section['sourceStart'] and word['end']<=section['sourceEnd']:
    mapped.append({**word,'sourceStart':word['start'],'sourceEnd':word['end'],'start':section['outputStart']+word['start']-section['sourceStart'],'end':section['outputStart']+word['end']-section['sourceStart']});break
   if word['start']<section['sourceEnd']<word['end'] or word['start']<section['sourceStart']<word['end']:warnings.append('A source cut crosses a measured word; review the edit before publication.')
 mapped.sort(key=lambda w:w['start']);(out/'words.json').write_text(json.dumps({'schemaVersion':1,'wordTimestamps':True,'timebase':'edited-episode-seconds','words':mapped},indent=2));groups=[];group=[]
 for w in mapped:
  if group and (w['start']-group[-1]['end']>.8 or w['end']-group[0]['start']>3.5 or sum(len(x['word'])+1 for x in group)+len(w['word'])>80):groups.append(group);group=[]
  group.append(w)
 if group:groups.append(group)
 srt='\n\n'.join(str(i+1)+'\n'+stamp(g[0]['start'],True)+' --> '+stamp(g[-1]['end'],True)+'\n'+html.escape(' '.join(w['word'].strip() for w in g)) for i,g in enumerate(groups))+'\n';(out/'captions.srt').write_text(srt);(out/'captions.vtt').write_text('WEBVTT\n\n'+re.sub(r'(\d{2}:\d{2}:\d{2}),(\d{3})',r'\1.\2',re.sub(r'(?m)^\d+\n','',srt)));outputs.append({'file':'captions.srt','kind':'captions'});outputs.append({'file':'words.json','kind':'transcript'})
frames=[]
for i,fraction in enumerate([.1,.5,.85]):
 file=f'thumbnail-reference-{i+1}.jpg';run(['-ss',min(cursor-.05,max(0,cursor*fraction)),'-i',master,'-frames:v','1','-vf','scale=1280:720','-q:v','3',out/file]);frames.append(file)
(out/'thumbnail-brief.json').write_text(json.dumps({'title':r['title'],'brief':r['thumbnailBrief'],'participants':[{'name':v['name'],'id':v['id']} for v in people],'referenceFrames':frames,'sizes':{'youtube':[1280,720],'podcastCover':[3000,3000]},'next':'Use the owner’s preferred AI image tool with these real reference frames; review and upload the finished thumbnail. No fabricated identity or automatic paid generation.'},indent=2))
(out/'edit-recipe.json').write_text(json.dumps(r,indent=2));outputs.append({'file':'edit-map.json','kind':'edit_recipe'});(out/'package.json').write_text(json.dumps({'schemaVersion':1,'recordingId':m['takeId'],'title':r['title'],'description':r['description'],'editedDurationSeconds':cursor,'chapters':chapters,'outputs':outputs,'thumbnailBrief':'thumbnail-brief.json','thumbnailReferences':frames,'warnings':sorted(set(warnings)),'publishing':{'youtube':'use_existing_authorized_calendar_tools','spotifyAudio':'rss_or_creator_host_upload','spotifyVideo':'approved_distribution_integration_required'},'originalsPreserved':True},indent=2))
