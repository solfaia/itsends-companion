"""Explicit editable-source export and a handoff manifest, never publication."""
import json,zipfile
from pathlib import Path

def package(build,result):
    B=Path(build);s=json.loads((B/'story.json').read_text());source=B/'editable-source.zip';kit=Path(__file__).parent
    with zipfile.ZipFile(source,'w',zipfile.ZIP_DEFLATED) as z:
        for p in kit.glob('*.py'):z.write(p,'kit/'+p.name)
        for p in [kit/'requirements.txt',kit/'runtime.json']:z.write(p,'kit/'+p.name)
        z.write(kit.parent/'captions.py','captions.py')
        # The export is an explicit allowlist, not a recursive workspace upload.
        chosen=['story.json','words.json','caption-cues.json','timeline.json','narration.wav','mix.wav']
        for name in chosen:z.write(B/name,name)
        images=set(list(s['brand'].get('assets',{}).values())+s['brand'].get('logoFrames',[])+[b['image'] for b in s['brand'].get('badges',{}).values()])
        for sh in s['shots']:images.update(sh.get('images',[]));images.update([sh['image']] if sh.get('image') else [])
        if isinstance(s.get('hook'),dict):images.add(s['hook']['file'])
        for name in images:z.write(B/name,name)
        z.writestr('README.txt','Editable local film source. Install the motion kit requirements and free Kokoro/Whisper runtimes first. Set ITSENDS_VOICE_RUNTIME, ITSENDS_WHISPER_PYTHON and ITSENDS_MOTION_FONT as needed. Run python render-project.py --aspect 9x16 (or 16x9) to rebuild the storyboard. Review it, then pass --approved HASH for that exact storyboard. No provider, upload or publishing call is made.\n')
        z.writestr('render-project.py',"""import os,sys,json,argparse
from pathlib import Path
if __name__=='__main__':
 p=argparse.ArgumentParser();p.add_argument('--aspect',choices=['9x16','16x9'],default='9x16');p.add_argument('--approved');a=p.parse_args()
 os.environ['ITSENDS_MOTION_ASPECT']=a.aspect;sys.path.insert(0,str(Path(__file__).parent/'kit'))
 from make_film import storyboard,make
 B=Path(__file__).parent
 if a.approved:print(json.dumps(make(B,a.approved,'ffmpeg','ffprobe',2)))
 else:print(json.dumps(storyboard(B)))
""")
    guide=None
    if s['ctaMode']=='keyword' and s.get('guide'):
        from guide_cover import cover
        image=cover(s,B,B/'guide-cover.png');recipe=dict(s['guide'])
        for section in recipe['sections']:
            if section.get('type')=='image':
                from explainer import asset
                section['filePath']=str(asset(B,section['filePath']))
        recipe['sections']=[dict(type='image',filePath=image),dict(type='page_break')]+recipe['sections'];recipe['brandName']=s['brand']['name']
        (B/'guide.recipe.json').write_text(json.dumps(recipe,indent=2));guide=str(B/'guide.recipe.json')
    manifest=dict(schemaVersion=1,seriesPlan=s.get('seriesPlan'),kitVersion=json.loads((kit/'runtime.json').read_text())['version'],platform=s.get('platform'),hook=s.get('hook'),files=dict(final=result['path'],source=str(source),words=str(B/'words.json'),guideRecipe=guide),libraryItems=s.get('libraryItems',[]),canonicalCharacters=s.get('canonicalCharacters',[]),provenance=result['provenance'],captions=s.get('platformCaptions') or ({'instagram':{'caption':s['cta']['postCaption']}} if s['ctaMode']=='keyword' else {}),deliveryEvidenceRequired=s['ctaMode']=='keyword',needsHumanReview=True)
    (B/'handoff.json').write_text(json.dumps(manifest,indent=2));return dict(sourceBundle=str(source),handoffManifest=str(B/'handoff.json'),guideRecipe=guide)
