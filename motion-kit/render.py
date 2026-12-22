"""Bounded parallel rendering; ordered frames piped to FFmpeg; per-frame proofs."""
import os,json,time,subprocess
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
import numpy as np
from PIL import Image
FILM=None

def init(build):
    global FILM
    from scene import Film
    FILM=Film(build)

def raw(index):
    from explainer import TEXT_LOG
    from qa_film import layout
    frame=FILM.frame(index/30);errors=layout(TEXT_LOG,*frame.size)
    if errors:raise ValueError('; '.join(errors))
    thumb=frame.resize((180,320) if frame.width<frame.height else (320,180)).convert('L')
    return frame.convert('RGB').tobytes(),thumb.tobytes()

def render(build,output,ffmpeg,workers=2,start=0,end=None):
    B=Path(build);timeline=json.loads((B/'timeline.json').read_text());duration=timeline['duration'];end=min(duration,end) if end is not None else duration
    if end<=start:raise ValueError('Empty render interval')
    wide=os.environ.get('ITSENDS_MOTION_ASPECT')=='16x9';W,H=(1920,1080) if wide else (1080,1920)
    first,last=round(start*30),round(end*30);workers=max(1,min(int(workers),4));t0=time.monotonic();done=0;proofpath=B/(Path(output).stem+'.proof.raw');proof=proofpath.open('wb')
    command=[ffmpeg,'-v','error','-y','-f','rawvideo','-pix_fmt','rgb24','-s',f'{W}x{H}','-r','30','-i','pipe:0','-an','-c:v','libx264','-preset','medium','-crf','19','-pix_fmt','yuv420p','-movflags','+faststart',str(output)]
    with (B/'encoder-errors.txt').open('wb') as log:
        ff=subprocess.Popen(command,stdin=subprocess.PIPE,stderr=log)
        try:
            with ProcessPoolExecutor(max_workers=workers,initializer=init,initargs=(str(B),)) as pool:
                # Submit only one small bounded batch; no unbounded completed-frame queue.
                for batch in range(first,last,workers*2):
                    futures=[pool.submit(raw,i) for i in range(batch,min(last,batch+workers*2))]
                    for future in futures:
                        data,small=future.result();ff.stdin.write(data);proof.write(small);done+=1
                    print(json.dumps(dict(stage='render',frames=done,totalFrames=last-first,elapsed=round(time.monotonic()-t0,2))),flush=True)
            ff.stdin.close()
            if ff.wait()!=0:raise RuntimeError('FFmpeg encoding failed; see local encoder-errors.txt')
        except BaseException:
            ff.kill();ff.wait();proof.close();raise
    proof.close()
    return dict(path=str(output),proof=str(proofpath),frames=last-first,renderSeconds=round(time.monotonic()-t0,2),workers=workers)
