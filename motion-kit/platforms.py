"""One voiced core, native platform endings and composition. No scheduling."""
import copy,re
PLATFORMS={'instagram':'9x16','tiktok':'9x16','youtube':'9x16','x':'16x9','linkedin':'16x9'}
CLOSERS={'tiktok':'Follow for more.','youtube':'Subscribe for more.','x':'The link is right below.','linkedin':'The link is right below.'}
def native_caption(spec,platform):
    original=spec.get('platformCaptions',{}).get(platform,{})
    if isinstance(original,str):original={'caption':original}
    if original.get('caption'):return dict(original)
    hook=spec['cues'][0].get('caption') or spec['cues'][0]['text'];site=spec['brand'].get('website','');feature=spec['feature']['name']
    if platform=='instagram':return dict(caption=spec['cta']['postCaption'])
    if platform=='youtube':return dict(title=hook[:60],caption=hook[:60]+'\n'+feature+'\n'+site+'\nSubscribe for more.')
    if platform=='tiktok':return dict(caption=hook+'\n'+feature+'\n'+site+'\nFollow for more.')
    if platform=='linkedin':return dict(caption=hook+'\n\n'+feature+'\nThe link is right below:\n'+site)
    return dict(caption=hook[:120]+'\n'+site+'\n'+CLOSERS['x'])

def prepare_platform(source,platform):
    if platform not in PLATFORMS:raise ValueError('Unsupported motion platform')
    from spec import resolve
    mode='keyword' if platform=='instagram' else 'link';spec=resolve(source,mode);spec['platform']=platform;spec['aspect']=PLATFORMS[platform]
    overrides=source.get('cta',{}).get('platform_lines',{}).get(platform,{})
    if not isinstance(overrides,dict):raise ValueError('Platform lines must map cue IDs to data')
    ids={c['id'] for c in spec['cues']}
    for cue in spec['cues']:
        cue.update({k:v for k,v in overrides.get(cue['id'],{}).items() if k!='id'})
    spec['cues'] += [dict(value,id=key) for key,value in overrides.items() if key not in ids]
    if platform!='instagram':
        closer=CLOSERS[platform]
        if not any(closer.lower().rstrip('.') in c.get('text','').lower() for c in spec['cues'][-3:]):
            end=next((i for i,shot in enumerate(spec['shots']) if shot['type']=='end'),None)
            if end is None:raise ValueError('Platform CTA needs an end-card shot')
            spec['cues'].append(dict(id='platform_closer',speaker=spec['cues'][-1]['speaker'],shot=end+1,text=closer,caption=closer,emotion='warm',kind='reaction',voiceover=True,closing_card=True))
        spec['cta']['linkLabel']={'tiktok':'Follow for more','youtube':'Subscribe for more','x':'The link is right below','linkedin':'The link is right below'}[platform]
        if platform in ('x','linkedin'):
            for cue in spec['cues']:
                for camera in cue.get('cam',[]):
                    if camera.get('camera') in ('wide','close'):camera['camera']='medium'
    for cue in spec['cues']:cue['caption']=re.sub(r'(?<![\w@])@([A-Za-z0-9_]+)',r'\1',cue.get('caption') or cue['text'])
    caption=native_caption(spec,platform)
    allowed=set(spec.get('verifiedPlatformMentions',{}).get(platform,[]))
    mentions=re.findall(r'(?<![\w@])@([A-Za-z0-9_][A-Za-z0-9_.]*)',caption['caption'])
    if any(name.rstrip('.') not in allowed for name in mentions):raise ValueError('Unverified platform @mention in '+platform+' caption; use the in-app username without @')
    spec['platformCaptions']={platform:caption}
    # Display substitutions for in-app usernames must not become public platform tags.
    spec['caption_subs']={k:re.sub(r'(?<![\w@])@([A-Za-z0-9_]+)',r'\1',v) for k,v in spec.get('caption_subs',{}).items()}
    return spec
