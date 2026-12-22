"""Sequential platform workers share voice-line cache, not process-global geometry."""
import json,os,subprocess,sys,hashlib,zipfile
from pathlib import Path
from spec import digest
from platforms import PLATFORMS

def run(request,platform,output,command):
    child=dict(request,command=command,output=str(output));child['input']={**request['input'],'platform':platform};child['input'].pop('platforms',None)
    if command=='render_film':child['input']['build']=str(Path(request['input']['build'])/platform);child['input']['approvedStoryboardHash']=request['input']['platformHashes'][platform]
    file=Path(output).parent/(platform+'-request.json');file.write_text(json.dumps(child))
    process=subprocess.Popen([sys.executable,'-I',str(Path(__file__).parent/'worker.py'),str(file)],stdout=subprocess.PIPE,text=True,env=dict(os.environ,ITSENDS_MOTION_ASPECT=PLATFORMS[platform]));result=None;failure=None
    for line in process.stdout:
        try:
            event=json.loads(line)
            if event.get('stage')=='complete':result=event['result']
            elif event.get('stage')=='failed':failure=event.get('error','failed')
            else:print(json.dumps({**event,'platform':platform}),flush=True)
        except json.JSONDecodeError:pass
    code=process.wait()
    if code or failure or result is None:raise ValueError('Platform worker failed: '+platform+': '+str(failure or code))
    return result

def prepare(request):
    out=Path(request['output']);platforms=request['input']['platforms']
    if not isinstance(platforms,list) or not 1<=len(platforms)<=5 or len(set(platforms))!=len(platforms) or any(p not in PLATFORMS for p in platforms):raise ValueError('Choose 1–5 distinct platforms')
    versions={p:run(request,p,out/p,'render_storyboard') for p in platforms};hashes={p:v['storyboardHash'] for p,v in versions.items()};value=dict(platforms=versions,platformHashes=hashes,storyboardHash=digest(hashes),approvalRequired=True,voiceReuse='One cached recording per common dialogue line; only distinct endings are additionally voiced.')
    (out/'platforms.json').write_text(json.dumps(value,indent=2));return value

def render(request):
    data=request['input'];plan=json.loads((Path(data['build'])/'platforms.json').read_text());hashes=plan['platformHashes']
    if not hashes or len(hashes)>5 or any(p not in PLATFORMS for p in hashes):raise ValueError('Invalid platform storyboard manifest')
    if data['approvedStoryboardHash']!=digest(hashes):raise ValueError('Approve the exact combined platform storyboard hash')
    request['input']={**data,'platformHashes':hashes};out=Path(request['output']);versions={p:run(request,p,out/p,'render_film') for p in hashes}
    source=out/'editable-platform-sources.zip'
    with zipfile.ZipFile(source,'w',zipfile.ZIP_DEFLATED) as archive:
        for platform,result in versions.items():archive.write(result['sourceBundle'],platform+'/editable-source.zip')
        archive.writestr('README.txt','Each platform folder contains its reviewed editable source. Extract its editable-source.zip and follow render-project.py. Common dialogue was reused from the same local voice cache. No scheduling or publication is performed.\n')
    manifests={p:json.loads(Path(result['handoffManifest']).read_text()) for p,result in versions.items()};manifest=dict(schemaVersion=1,files=dict(finals=[dict(platform=p,path=result['path'],aspect=PLATFORMS[p],cta='keyword' if p=='instagram' else 'link') for p,result in versions.items()],source=str(source)),captions={p:m['captions'][p] for p,m in manifests.items()},canonicalCharacters=next(iter(manifests.values())).get('canonicalCharacters',[]),seriesPlan=next(iter(manifests.values())).get('seriesPlan'),kitVersion=next(iter(manifests.values())).get('kitVersion'),deliveryEvidenceRequired='instagram' in versions,libraryItems=next(iter(manifests.values()))['libraryItems'],provenance=next(iter(manifests.values()))['provenance'],needsHumanReview=True,storyboardHash=data['approvedStoryboardHash'])
    path=out/'handoff.json';path.write_text(json.dumps(manifest,indent=2));return dict(versions=versions,handoffManifest=str(path),sourceBundle=str(source),guideRecipe=versions.get('instagram',{}).get('guideRecipe'),storyboardHash=data['approvedStoryboardHash'],needsHumanReview=True)
