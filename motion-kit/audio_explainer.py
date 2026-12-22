"""Deterministic local score/foley, ducked beneath narration. No audio service."""
import numpy as np,soundfile as sf,math

def mix(build,spec):
    from pathlib import Path
    B=Path(build);voice,sr=sf.read(B/'narration.wav');voice=voice.mean(axis=1) if voice.ndim>1 else voice
    t=np.arange(len(voice))/sr;music=spec.get('music',{});seed=sum(map(ord,music.get('style','warm-pop')+music.get('prog','I-vi-IV-V')));key=music.get('key',0)
    bpm={'warm-pop':100,'lofi':82,'bright-house':118,'chill-pluck':96,'cinematic':72}.get(music.get('style'),100);beat=60/bpm;chords=[0,9,5,7] if seed%2 else [0,5,9,7]
    out=np.zeros(len(t));root=48+key
    for k,offset in enumerate(chords):
        gate=(np.floor(t/(beat*4)).astype(int)%4==k).astype(float)
        for degree in (0,4,7):
            f=440*2**((root+offset+degree-69)/12);out+=.007*np.sin(2*np.pi*f*t)*gate
    out*=.45+.55*np.exp(-np.mod(t,beat)*7)
    loud=np.convolve(np.abs(voice),np.ones(max(1,int(sr*.07)))/max(1,int(sr*.07)),mode='same');out*=1-np.clip(loud*6,0,.85)
    if spec.get('introSnap') and 'hook' not in spec:
        rng=np.random.default_rng(19);start=int(.05*sr);n=min(len(out)-start,int(.08*sr))
        if n>0:out[start:start+n]+=.1*rng.normal(size=n)*np.exp(-np.arange(n)/(sr*.009))
    mixed=voice+out
    import hooks
    selected=hooks.resolve(spec.get('hook'),B)
    if selected:
        sound=selected['sound'];sound=np.interp(np.arange(round(len(sound)*sr/hooks.SR))*hooks.SR/sr,np.arange(len(sound)),sound)
        at=int(hooks.AT*sr);sound=sound[:max(0,len(mixed)-at)];mixed[at:at+len(sound)]+=selected['gain']*sound
    # Peak-normalize once after the hook, retaining the same narration source.
    mixed*=.95/max(.95,float(np.max(np.abs(mixed))))
    sf.write(B/'mix.wav',mixed,sr,subtype='PCM_16')
