"""Blocking QA, with encoded-artifact checks kept distinct from human perception."""
import json,subprocess,math
from pathlib import Path
import numpy as np
from spec import check_script
from castfilm import MIN_APP,MIN_CHAR

def layout(logs,W,H):
    errors=[]
    for row in logs:
        x0,y0,x1,y1=row['bounds']
        if min(x0,W-x1)<W*.045-.5:errors.append('Text crosses horizontal safe margin: '+row['text'])
        if row.get('role')!='label' and (y0<H*.095-.5 or y1>H*.70+.5):errors.append('Feature text enters platform/caption zone: '+row['text'])
        if row['actual']<row['requested']*.8:errors.append('Text shrunk over 20%: '+row['text'])
    return errors

def timeline_qa(spec,lines,timeline):
    errors,warnings=check_script(spec);words=[w for l in lines for w in l['words']]
    from words import degenerate
    for line in lines:
        if degenerate([(w['w'],w['start'],w['end']) for w in line['words']]):errors.append('Collapsed word timing in '+line['id'])
        previous=line['start']
        for w in line['words']:
            if not line['start']-.001<=w['start']<w['end']<=line['end']+.001 or w['start']<previous-.02:errors.append('Invalid word alignment in '+line['id'])
            previous=w['end']
    import sys
    sys.path.insert(0,str(Path(__file__).parent.parent))
    from captions import rows
    grouped=rows(lines,spec.get('cta',{}).get('keyword'),spec.get('caption_subs'),set(spec.get('cta',{}).get('keyword_lines',{})))
    for w in words:
        mid=(w['start']+w['end'])/2
        if not any(r['start']<=mid<=r['end'] for r in grouped):errors.append('Spoken word has no displayed caption')
    for row in grouped:
        if len(row['words'])>4 or len(' '.join(w['w'] for w in row['words']))>22:errors.append('Caption row exceeds four words / 22 characters')
    if spec.get('platform'):
        last=timeline['segments'][-1] if timeline.get('segments') else {}
        if last.get('kind')!='feature' or spec['shots'][last['shot']]['type']!='end':errors.append('Platform film must finish on its visible CTA end card')
    visible_types={spec['shots'][s['shot']]['type'] for s in timeline['segments'] if s['kind']=='feature'}
    for pillar in spec.get('brand',{}).get('pillars',[]):
        if not visible_types.intersection(pillar.get('show_any',[])):errors.append('Pillar is never visibly shown: '+str(pillar.get('id')))
    for s in timeline['segments']:
        minimum=MIN_APP if s['kind']=='feature' else MIN_CHAR
        if s['end']-s['start']<minimum-.001:errors.append('Short '+s['kind']+' shot')
        for t in (s['start'],s['end']):
            if min(abs(t-b) for b in timeline['boundaries'])>.002:errors.append('Cut is not at a phrase boundary')
            if any(w['start']+.008<t<w['end']-.008 for w in words):errors.append('Cut falls inside a spoken word')
    return dict(passed=not errors,errors=sorted(set(errors)),warnings=warnings)

def encoded(path,ffmpeg,ffprobe,proof):
    info=json.loads(subprocess.check_output([ffprobe,'-v','error','-show_streams','-show_format','-of','json',str(path)]));video=next(s for s in info['streams'] if s['codec_type']=='video');audio=next((s for s in info['streams'] if s['codec_type']=='audio'),None)
    errors=[]
    if video['codec_name']!='h264' or not audio or audio['codec_name']!='aac':errors.append('Expected H264/AAC delivery')
    width,height=180,320
    if video['width']>video['height']:width,height=320,180
    command=[ffmpeg,'-v','error','-i',str(path),'-vf',f'scale={width}:{height},format=gray','-f','rawvideo','pipe:1']
    size=width*height;count=0;maximum=0.;total=0.
    process=subprocess.Popen(command,stdout=subprocess.PIPE,stderr=subprocess.PIPE)
    with open(proof,'rb') as reference:
        while True:
            actual=process.stdout.read(size);expected=reference.read(size)
            if not actual and not expected:break
            if len(actual)!=size or len(expected)!=size:errors.append('Encoded frame count differs from renderer');break
            a=np.frombuffer(actual,np.uint8);e=np.frombuffer(expected,np.uint8);residual=float(np.mean(np.abs(a.astype(float)-e.astype(float))));maximum=max(maximum,residual);total+=residual;count+=1
    if errors:process.kill()
    stderr=process.communicate()[1]
    if process.returncode!=0 and not errors:errors.append('Final MP4 cannot be decoded completely')
    if maximum>14:errors.append('Encoded motion/content diverges from the ordered render')
    return dict(passed=not errors,errors=errors,decodedFrames=count,maxFrameResidual=round(maximum,3),meanFrameResidual=round(total/max(1,count),3),width=video['width'],height=video['height'],duration=float(info['format']['duration']),perceptualReview='Sound-enabled human review remains required; numeric residual is not listening or acting approval.')
