"""Local worker entry point; all inputs are data, never module/shell names."""
import json,os,sys,traceback
os.environ['ORT_DISABLE_TELEMETRY'] = os.environ['HF_HUB_DISABLE_TELEMETRY'] = '1'  # before any speech library loads: no usage data to Microsoft or Hugging Face
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parent))

def main(request):
    command=request['command'];data=request.get('input',{});root=Path(request['workspace']).resolve();out=Path(request['output']).resolve();out.mkdir(parents=True,exist_ok=True)
    if command=='render_storyboard' and data.get('platforms'):
        from batch import prepare
        return prepare(request)
    if command=='render_film' and (Path(data['build'])/'platforms.json').is_file():
        from batch import render
        return render(request)
    if command=='audition_hooks':
        from hook_reel import audition
        return audition(data['build'],out,data.get('hooks'),request['ffmpeg'],root)
    # The Node runner chooses runtime, executables and the job output. Customer JSON cannot override them.
    if command=='setup':
        from runtime import setup
        return setup(data['runtime'])
    if command=='preview_character':
        from preview import sheets
        return dict(files=sheets(data['spec'],out))
    if command=='preview_set':
        from preview import camera_sheet
        return dict(file=camera_sheet(data['spec'],out/'cameras.png'),cameras=[dict(name=n,file=str(out/('camera-'+n+'.png'))) for n in ['wide','medium','close','side','over']])
    if command=='voice_script' and data['spec'].get('audition') is True:
        from spec import require,text
        from voice_script import kokoro
        story=data['spec'];require(1<=len(story.get('cues',[]))<=6,'Audition one to six voices')
        for c in story['cues']:
            require(text(c.get('text'),300) and c.get('speaker') in story.get('speakers',{}),'Invalid audition cue')
        (out/'story.json').write_text(json.dumps(story));kokoro(story,out/'narration.wav',out/'caption-cues.json')
        return dict(narration=str(out/'narration.wav'),cues=str(out/'caption-cues.json'),audition=True,voices=story['speakers'])
    if command in ('voice_script','render_storyboard'):
        from make_film import prepare,storyboard
        spec={**data['spec'],**({'platform':data['platform']} if data.get('platform') else {})}
        prepare(spec,out,root,data.get('cta','link'))
        return storyboard(out) if command=='render_storyboard' else dict(narration=str(out/'narration.wav'),cues=str(out/'caption-cues.json'),words=str(out/'words.json'))
    if command=='word_timings':
        from words import main
        main(data['build']);return dict(words=str(Path(data['build'])/'words.json'))
    if command in ('render_film','lipsync_test'):
        import shutil
        source=Path(data['build']);story=json.loads((source/'story.json').read_text());files=['story.json','words.json','caption-cues.json','timeline.json','narration.wav','mix.wav']
        files+=list(story['brand'].get('assets',{}).values())+story['brand'].get('logoFrames',[])+[b['image'] for b in story['brand'].get('badges',{}).values()]
        if isinstance(story.get('hook'),dict):files.append(story['hook']['file'])
        for sh in story['shots']:files+=sh.get('images',[]);files+=[sh['image']] if sh.get('image') else []
        from explainer import asset
        for name in set(files):
            target=(out/name).resolve();selected=(source/name).resolve()
            if not selected.is_relative_to(source.resolve()) or not target.is_relative_to(out.resolve()):raise ValueError('Unsafe selected source path')
            target.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(selected,target)
        from make_film import make
        return make(out,data['approvedStoryboardHash'],request['ffmpeg'],request['ffprobe'],data.get('workers',2),data.get('start',0),data.get('end') if command=='lipsync_test' else None)
    if command=='qa_film':
        from qa_film import timeline_qa
        build=Path(data['build']);return timeline_qa(*[json.loads((build/f).read_text()) for f in ['story.json','words.json','timeline.json']])
    raise ValueError('Unknown local motion command')

if __name__=='__main__':
    try:
        request=json.loads(Path(sys.argv[1]).read_text());result=main(request)
        print(json.dumps(dict(stage='complete',result=result)),flush=True)
    except Exception as e:
        print(json.dumps(dict(stage='failed',error=str(e))),flush=True);traceback.print_exc(file=sys.stderr);sys.exit(1)
