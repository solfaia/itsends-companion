"""Local pipeline. Voice -> measured words -> compiled storyboard -> approved render."""
import os,json,sys,shutil,subprocess,time,hashlib
from pathlib import Path
from PIL import Image,ImageDraw
from spec import film,resolve,digest,check_script
from director import direct,balance
from castfilm import compile_timeline
from qa_film import timeline_qa,layout,encoded

def write(path,value):
    path=Path(path);tmp=path.with_suffix(path.suffix+'.tmp');tmp.write_text(json.dumps(value,indent=2));tmp.replace(path)

def prepare(spec,build,root,mode='link',voice=True):
    B=Path(build);B.mkdir(parents=True,exist_ok=True);
    from platforms import prepare_platform
    s=prepare_platform(film(spec),spec['platform']) if spec.get('platform') else resolve(film(spec),mode);
    import hooks
    if 'hook' not in s:s['hook']=hooks.assign([s])[0][1]
    selected=hooks.resolve(s.get('hook'),root)
    if selected and selected.get('file'):s['hook']={k:selected[k] for k in ('name','file','visual','gain','label')}
    if selected and s['cues']:s['cues'][0].setdefault('at',.20)
    s['cues']=direct(s)
    if s.get('platform') in ('x','linkedin'):
        for cue in s['cues']:
            for camera in cue.get('cam',[]):camera['camera']='medium'
    errors,_=check_script(s)
    if errors:raise ValueError('SCRIPT CHECK FAILED: '+'; '.join(errors))
    # Copy only declared selected image inputs, never an entire project tree.
    from explainer import asset
    names=list(s['brand'].get('assets',{}).values())+s['brand'].get('logoFrames',[])+[b['image'] for b in s['brand'].get('badges',{}).values()]
    if isinstance(s.get('hook'),dict):
        hook_name=s['hook']['file'];source=hooks.hook_file(root,hook_name);target=B/hook_name
        target.parent.mkdir(parents=True,exist_ok=True)
        if source.resolve()!=target.resolve():shutil.copyfile(source,target)
    for shot in s['shots']:names.extend(shot.get('images',[]));names.extend([shot['image']] if shot.get('image') else [])
    for name in set(names):
        source=asset(root,name);target=B/name;target.parent.mkdir(parents=True,exist_ok=True)
        if source.resolve()!=target.resolve():shutil.copyfile(source,target)
    s['speakers']={who:dict(kokoro=s['characters'][who].get('voice',{}).get('kokoro','am_michael' if who=='him' else 'af_heart'),kokoro_speed=1.1) for who in ('him','her')}
    s['gap']=s.get('gap',.16);s['tail']=max(2.2,s.get('tail',2.2));s['kokoro_direct']=False;s['kokoro_polish']=False
    for i,c in enumerate(s['cues']):
        if i and c.get('shot')!=s['cues'][i-1].get('shot'):c['gap']=max(c.get('gap',s['gap']),s['gap']+.5)
    fingerprint=digest(s);cache=B/'voice-input.sha256';has_cache=cache.exists() and cache.read_text()==fingerprint and (B/'narration.wav').is_file() and (B/'words.json').is_file()
    write(B/'story.json',s)
    if voice and not has_cache:
        print(json.dumps(dict(stage='voice',message='Plain Kokoro; local and free')),flush=True)
        from voice_script import kokoro
        kokoro(s,B/'narration.wav',B/'caption-cues.json')
        transcriber=os.environ.get('ITSENDS_WHISPER_PYTHON',sys.executable);env=dict(os.environ,ITSENDS_MOTION_LANGUAGE=s.get('language','en'))
        subprocess.run([transcriber,'-I',str(Path(__file__).parent/'words.py'),str(B)],env=env,check=True)
        cache.write_text(fingerprint)
    if not (B/'words.json').exists():raise ValueError('Measured word timings are required')
    import soundfile as sf
    info=sf.info(B/'narration.wav');duration=info.frames/info.samplerate;lines=json.loads((B/'words.json').read_text());timeline=compile_timeline(s,lines,duration,B);qa=timeline_qa(s,lines,timeline)
    if not qa['passed']:raise ValueError('; '.join(qa['errors']))
    write(B/'timeline.json',timeline);write(B/'preflight.json',qa)
    from audio_explainer import mix
    mix(B,s)
    return s,timeline,fingerprint

def storyboard(build):
    from scene import Film
    from explainer import TEXT_LOG
    B=Path(build);f=Film(B);frames=[];details=[]
    for sg in f.timeline['segments']:
        t=(sg['start']+sg['end'])/2;image=f.frame(t);errors=layout(TEXT_LOG,*image.size)
        if errors:raise ValueError('; '.join(errors))
        frames.append(image);details.append(dict(start=sg['start'],end=sg['end'],picture=sg.get('camera',f.spec['shots'][sg['shot']]['type'] if sg['kind']=='feature' else 'presenter'),cue=sg.get('cue')))
    W,H=(270,480) if frames[0].width<frames[0].height else (480,270);cols=4;rows=(len(frames)+cols-1)//cols;sheet=Image.new('RGB',(cols*W,rows*(H+40)),(20,24,20));d=ImageDraw.Draw(sheet)
    for i,im in enumerate(frames):
        x=i%cols*W;y=i//cols*(H+40);sheet.paste(im.resize((W,H)),(x,y));d.text((x+5,y+H+8),f'{details[i]["start"]:.2f}–{details[i]["end"]:.2f}s · {details[i]["picture"]}',fill='white')
    path=B/'storyboard.png';sheet.save(path)
    # The approval hash includes all effective inputs, measured timing and compiled edits.
    names=list(f.spec['brand'].get('assets',{}).values())+f.spec['brand'].get('logoFrames',[])+[b['image'] for b in f.spec['brand'].get('badges',{}).values()]
    for sh in f.spec['shots']:names.extend(sh.get('images',[]));names.extend([sh['image']] if sh.get('image') else [])
    if isinstance(f.spec.get('hook'),dict):names.append(f.spec['hook']['file'])
    kitHash=hashlib.sha256(b''.join(p.read_bytes() for p in sorted(Path(__file__).parent.glob('*.py')))+ (Path(__file__).parent.parent/'captions.py').read_bytes()).hexdigest();fontFile=__import__('kit').font('round-heavy',62).path;fontHash=hashlib.sha256(Path(fontFile).read_bytes()).hexdigest();approval=digest(dict(spec=f.spec,words=f.words,timeline=f.timeline,kit=kitHash,font=fontHash,audio=hashlib.sha256((B/'narration.wav').read_bytes()).hexdigest(),assets={name:hashlib.sha256((B/name).read_bytes()).hexdigest() for name in set(names)},aspect=os.environ.get('ITSENDS_MOTION_ASPECT','9x16')));write(B/'storyboard.json',dict(hash=approval,duration=f.duration,balance=balance(f.timeline['segments']),shots=details,script=[{k:c.get(k) for k in ('id','speaker','text','caption','emotion')} for c in f.spec['cues']]))
    return dict(storyboard=str(path),manifest=str(B/'storyboard.json'),storyboardHash=approval,duration=f.duration,approvalRequired=True)

def make(build,approved,ffmpeg,ffprobe,workers=2,start=0,end=None):
    B=Path(build);current=storyboard(B)
    if approved!=current['storyboardHash']:raise ValueError('Approve the current storyboard hash before the full render')
    from render import render
    ar=os.environ.get('ITSENDS_MOTION_ASPECT','9x16');partial=start>0 or end is not None;silent=B/('lipsync-silent.mp4' if partial else f'silent-{ar}.mp4')
    result=render(B,silent,ffmpeg,workers,start,end);output=B/('lipsync.mp4' if partial else f'film-{ar}.mp4');audio=B/'mix.wav';args=[ffmpeg,'-v','error','-y','-i',str(silent)]
    if start:args+=['-ss',str(start)]
    args+=['-i',str(audio),'-map','0:v','-map','1:a','-c:v','copy','-af','loudnorm=I=-16:TP=-1.5:LRA=11,aresample=48000','-c:a','aac','-b:a','192k','-movflags','+faststart','-shortest',str(output)]
    subprocess.run(args,check=True);qa=encoded(output,ffmpeg,ffprobe,result['proof']);write(B/(output.stem+'.qa.json'),qa)
    if not qa['passed']:raise ValueError('; '.join(qa['errors']))
    result.update(path=str(output),qa=qa,needsHumanReview=True,storyboardHash=approved,provenance=dict(toolsUsed=['Itsends motion kit','Kokoro','FFmpeg'],aiGeneratedMedia=True,syntheticVoice=True,illustrativeInterface=True),libraryItems=json.loads((B/'story.json').read_text()).get('libraryItems',[]))
    if not partial:
        from package_film import package
        result.update(package(B,result))
    write(B/(output.stem+'.result.json'),result);return result
