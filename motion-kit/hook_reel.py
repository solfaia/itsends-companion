"""Audition approved/custom/no-hook choices on the selected film's real opening."""
import json,os,subprocess
from pathlib import Path
import numpy as np,soundfile as sf
import hooks,kit
from PIL import ImageDraw

def audition(build,output,choices,ffmpeg,root=None):
    from scene import Film
    out=Path(output);out.mkdir(parents=True,exist_ok=True);film=Film(build);original=film.spec.get('hook');voice,sr=sf.read(Path(build)/'narration.wav');voice=voice.mean(axis=1) if voice.ndim>1 else voice
    choices=choices or hooks.HOUSE
    if not 1<=len(choices)<=20:raise ValueError('Audition 1–20 explicit hook options')
    duration=min(3.0,film.duration);frames=round(duration*kit.FPS);segments=[];options=[]
    for i,choice in enumerate(choices):
        selected=hooks.resolve(choice,root or build);identifier=(selected or {}).get('name','none');film.spec['hook']=choice
        if selected and selected.get('file'):film.spec['hook']={k:selected[k] for k in ('name','file','visual','gain','label')}
        width,height=(360,640) if kit.W<kit.H else (640,360);silent=out/(str(i)+'-silent.mp4');path=out/(str(i)+'-option.mp4');audio=out/(str(i)+'-audio.wav')
        proc=subprocess.Popen([ffmpeg,'-v','error','-y','-f','rawvideo','-pix_fmt','rgb24','-s',f'{width}x{height}','-r',str(kit.FPS),'-i','pipe:0','-c:v','libx264','-preset','veryfast','-pix_fmt','yuv420p',str(silent)],stdin=subprocess.PIPE)
        for frame in range(frames):
            image=film.frame(frame/kit.FPS).resize((width,height));draw=ImageDraw.Draw(image);draw.rectangle((0,0,width,40),fill='#171b16');draw.text((12,12),str(i+1)+' · '+(selected or {}).get('label','No hook'),fill='white');proc.stdin.write(image.tobytes())
        proc.stdin.close()
        if proc.wait():raise ValueError('Hook preview render failed')
        mixed=np.zeros(round(duration*sr));part=voice[:len(mixed)];mixed[:len(part)]=part
        saved=None
        if selected:
            sound=selected['sound'];normalized=out/(str(i)+'-hook.wav');sf.write(normalized,sound,hooks.SR,subtype='PCM_16');saved=str(normalized)
            sound=np.interp(np.arange(round(len(sound)*sr/hooks.SR))*hooks.SR/sr,np.arange(len(sound)),sound);at=round(hooks.AT*sr);sound=sound[:max(0,len(mixed)-at)];mixed[at:at+len(sound)]+=selected['gain']*sound
        mixed*=.95/max(.95,float(np.max(np.abs(mixed))));sf.write(audio,mixed,sr,subtype='PCM_16')
        subprocess.run([ffmpeg,'-v','error','-y','-i',str(silent),'-i',str(audio),'-c:v','copy','-c:a','aac','-shortest','-movflags','+faststart',str(path)],check=True);segments.append(path)
        options.append(dict(id=identifier,index=i,name=(selected or {}).get('label','No hook'),visual=(selected or {}).get('visual','none'),gain=(selected or {}).get('gain',0),file=saved,custom=isinstance(choice,dict) or isinstance(choice,str) and choice not in hooks.HOOKS and choice!='none'))
    film.spec['hook']=original;listing=out/'concat.txt';listing.write_text(''.join("file '"+str(p).replace("'","'\\''")+"'\n" for p in segments));reel=out/'hook-audition.mp4';subprocess.run([ffmpeg,'-v','error','-y','-f','concat','-safe','0','-i',str(listing),'-c','copy','-movflags','+faststart',str(reel)],check=True)
    return dict(reel=str(reel),hooks=options,audition=True,needsHumanReview=True)
