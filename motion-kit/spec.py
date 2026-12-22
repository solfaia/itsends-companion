"""Versioned data validation and script checks. No code/provider execution."""
import copy, json, re, math, hashlib
from datetime import datetime
HAIR={'short-curly-fade','long-wavy','bun','ponytail','bob','braids','buzz','bald','afro'}
TOPS={'tee','sweater','knit-sweater','hoodie','shirt','blazer'}
SETS={'office','home-office','lounge','living-room','studio','cafe','workshop','kitchen','outdoors'}
CAMERAS={'wide','medium','close','side','over'}
FEATURES={'bignum','button','log','summary','cards','quote','feed','avatar','tasks','streak','stake','report','lock','wordmark','end','evolution','lineup','prestige','tribute','install','tabs','group','leaderboard'}
def require(value,message):
    if not value: raise ValueError(message)
def text(v,n=200):return isinstance(v,str) and 0<len(v)<=n and not re.search(r'[\x00-\x08\x0b\x0c\x0e-\x1f]',v)
def color(v):return isinstance(v,str) and re.fullmatch(r'#[0-9a-fA-F]{6}',v)
def digest(value):return hashlib.sha256(json.dumps(value,sort_keys=True,separators=(',',':'),ensure_ascii=False).encode()).hexdigest()
def character(s):
    require(isinstance(s,dict) and s.get('schemaVersion',1)==1 and text(s.get('name'),120),'CharacterSpec needs schemaVersion=1 and a name')
    require(color(s.get('body',{}).get('skin','#E2B693')),'Invalid skin colour')
    require(.65<=s.get('body',{}).get('shoulders',1)<=1.35,'Shoulders out of range')
    h=s.get('head',{});hair=h.get('hair',{})
    require(hair.get('style','short-curly-fade') in HAIR,'Unsupported hairstyle')
    require(color(hair.get('colour','#2E2018')) and color(h.get('eyes',{}).get('iris','#58341E')) and color(h.get('lip','#CC8678')),'Invalid hair/iris/lip colour')
    require(h.get('facial_hair','none') in {'none','stubble','short-beard','full-beard','moustache'},'Unsupported facial hair')
    require(h.get('face','oval') in {'oval','soft-oval','round','angular'},'Unsupported face')
    require(h.get('brows',{}).get('style','straight') in {'straight','arched','thick'} and 3<=h.get('brows',{}).get('thickness',10)<=20,'Invalid brows')
    outfit=s.get('outfit',{});require(outfit.get('top','tee') in TOPS and color(outfit.get('colour','#34473D')),'Invalid top')
    require(outfit.get('accessory','none') in {'none','glasses','necklace','gold-necklace','earrings','cap'},'Invalid accessory')
    require(re.fullmatch(r'[a-z]{2}_[a-z0-9_]+',s.get('voice',{}).get('kokoro','af_heart')) is not None,'Invalid voice identifier')
    return s
def setting(s):
    require(isinstance(s,dict) and s.get('preset') in SETS,'Unsupported set preset')
    require(color(s.get('accent','#C89054')),'Invalid set accent')
    for prop in s.get('props',[]):require(isinstance(prop,dict) and prop.get('kind') in {'plant','mug','notebook','lamp','notes','tools'} and 0<=prop.get('amount',1)<=20,'Invalid story prop')
    return s
def resolve(spec,mode):
    require(mode in ('link','keyword'),'Invalid CTA mode');out=copy.deepcopy(spec)
    if mode=='keyword':
        swap=spec.get('cta',{}).get('keyword_lines',{});require(swap,'No Instagram keyword variant')
        ids={c['id'] for c in out['cues']}
        out['cues']=[dict(c,**{k:v for k,v in swap.get(c['id'],{}).items() if k!='id'}) for c in out['cues']]
        out['cues'] += [dict(v,id=k) for k,v in swap.items() if k not in ids]
    out['ctaMode']=mode;return out

def check_script(spec):
    errors=[];warnings=[]
    def check(v,msg):
        if not v:errors.append(msg)
    cues=spec.get('cues',[]);brand=spec.get('brand',{});feature=spec.get('feature',{});roles=spec.get('roles',{'problem':'him','fix':'her'})
    check(2<=len(cues)<=400,'Film needs two presenters and dialogue cues')
    check(text(brand.get('name'),120),'Missing brand name')
    pillars=brand.get('pillars',[]);check(2<=len(pillars)<=4,'Interview and save 2–4 verified brand pillars')
    facts=brand.get('verifiedFacts',[]);known={f.get('id') for f in facts if all(text(f.get(k),2000) for k in ['id','claim','source','verifiedAt'])}
    check(bool(known),'Missing sourced verified product facts')
    spoken=' '.join(c.get('text','') for c in cues).lower();types={s.get('type') for s in spec.get('shots',[])}
    check(len({c.get('id') for c in cues})==len(cues),'Duplicate cue ids')
    check(set(roles.values())=={'him','her'},'Roles must assign him/her once each')
    check(any(c.get('voiceover') or c.get('text','').lower().startswith(('look','see ','watch ')) for c in cues),'Include a pointing voice-over so the feature gets a moment to breathe')
    for c in cues:
        check(c.get('speaker') in ('him','her'),'Unknown speaker '+str(c.get('id')))
        check(text(c.get('text'),1200),'Missing/oversized cue text')
        if c.get('kind')=='fact' or c.get('bridge'):
            check(bool(c.get('claimIds')) and all(i in known for i in c.get('claimIds',[])),'Unverified product claim in '+str(c.get('id')))
        if re.search(r'\bfree\b',c.get('text',''),re.I):check(any(f.get('id')==c.get('offerClaimId') and f.get('id') in known and re.search(r'\bfree\b',f.get('claim',''),re.I) for f in facts) or any(i in known and re.search(r'\bfree\b',f.get('claim',''),re.I) for i in c.get('claimIds',[]) for f in facts if f.get('id')==i),'Unverified free offer in '+str(c.get('id')))
        check(c.get('emotion') or bool(c.get('cam')) and all(v.get('perf') for v in c.get('cam',[])),'Give every thought an emotion: '+str(c.get('id')))
    plan=spec.get('seriesPlan')
    if plan and not spec.get('seriesOverrideReason'):
        check(cues[0]['speaker']==plan['opener'],'Alternate the series opener: use '+plan['opener'])
        check(roles==plan['roles'],'Rotate the series problem/fix roles and their sets')
        if spec.get('ctaMode')=='keyword':
            ids=[next(iter(spec['cta']['keyword_lines'])),spec['cta'].get('benefit_line'),list(spec['cta']['keyword_lines'])[-1]]
            actual=[next((c.get('speaker') for c in cues if c['id']==i),None) for i in ids]
            check(actual==plan['ctaSpeakers'],'Rotate the CTA/benefit/closing speakers to '+str(plan['ctaSpeakers']))
    bi=next((i for i,c in enumerate(cues) if c.get('id')==feature.get('bridge')),None)
    check(bi is not None and bi>=2,'Missing bridge after hook and reaction')
    if bi is not None:
        bridge=cues[bi];check(bridge.get('speaker')==roles['fix'],'Fixer must deliver the bridge')
        names=feature.get('spokenNames',[feature.get('name','')]);check(any(n and n.lower() in bridge.get('text','').lower() for n in names),'Bridge must name the feature')
        check(bi+1<len(cues) and cues[bi+1].get('speaker')==roles['problem'],'Other presenter must react/question after bridge')
        check(not any(c.get('kind')=='explanation' for c in cues[:bi+2]),'Explanation occurs before bridge/reaction')
    for p in pillars:
        groups=p.get('say_all') or [p.get('say_any',[])]
        check(all(any(re.search(r'\b'+re.escape(w.lower())+r'\b',spoken) for w in group) for group in groups),'Pillar is not fully said: '+str(p.get('id')))
        check(bool(types.intersection(p.get('show_any',[]))),'Pillar is not shown: '+str(p.get('id')))
        check(all(i in known for i in p.get('claimIds',[])) and bool(p.get('claimIds')),'Pillar lacks verified facts: '+str(p.get('id')))
    platform=spec.get('platform')
    if platform:
        from platforms import PLATFORMS,CLOSERS
        check(platform in PLATFORMS,'Unsupported platform version')
        if platform in PLATFORMS:check(spec.get('aspect')==PLATFORMS[platform],'Wrong platform aspect ratio')
        if platform!='instagram' and platform in CLOSERS:
            check(CLOSERS[platform].lower().rstrip('.') in ' '.join(c.get('text','') for c in cues[-3:]).lower(),'Missing spoken platform closer')
            check(bool(spec.get('platformCaptions',{}).get(platform,{}).get('caption')),'Missing native platform caption')
    cta=spec.get('cta',{})
    if spec.get('ctaMode')=='keyword':
        keyword=cta.get('keyword','');check(bool(re.fullmatch(r'[A-Za-z][A-Za-z-]{1,29}',keyword)),'Keyword must be one spoken word')
        offer=cta.get('startOffer',{})
        check(text(offer.get('spoken')) and text(offer.get('label')) and offer.get('claimId') in known,'CTA needs a verified, truthful next-step offer')
        check(bool(offer.get('spoken')) and offer['spoken'].lower() in spoken,'Speak the next-step offer in the CTA')
        for field in ('endCard','postCaption'):check(bool(offer.get('label')) and offer['label'].lower() in cta.get(field,'').lower(),field+' must include the next-step offer')
        bid=cta.get('benefit_line');benefit=next((c for c in cues if c.get('id')==bid),{})
        check(bool(re.match(r"(and |so |plus )?(here.s what|here is what|what.s in it|what you get|inside,? you|you get|you.ll get)",benefit.get('text','').lower())),'CTA benefits need a signpost')
        check(all(w.lower() in benefit.get('text','').lower() for w in cta.get('guideWins',[])),'Speak the actual guide wins in the benefit line')
        check(len(cta.get('guideWins',[])) in (2,3) and text(cta.get('guideTitle')),'CTA needs a topic guide with 2–3 actual wins')
        check(cta.get('delivery',{}).get('platform')=='instagram','Keyword/DM CTA is Instagram only')
        evidence=cta.get('delivery',{}).get('workingFlowEvidence',{})
        check(all(text(evidence.get(k),2000) for k in ('accountId','workflowId','source','verifiedAt')),'Verify the exact Instagram account and working reply/DM flow before promising delivery')
        check(isinstance(spec.get('guide'),dict) and bool(spec['guide'].get('sections')),'Write the promised topic guide before rendering the keyword version')
        for field in ['postCaption','endCard']:
            value=cta.get(field,'');check(keyword.lower() in value.lower() and all(w.lower() in value.lower() for w in cta.get('guideWins',[])),field+' must repeat keyword and guide wins')
        check(bool(cues) and keyword.lower() in cues[-1].get('text','').lower(),'Closing line must repeat the keyword')
        if platform=='instagram':
            native=spec.get('platformCaptions',{}).get(platform,{}).get('caption','').lower()
            check(keyword.lower() in native and all(w.lower() in native for w in cta.get('guideWins',[])) and offer.get('label','').lower() in native,'Native Instagram caption must preserve keyword, guide wins and truthful offer')
    else:
        check(not re.search(r'\b(comment\s+\w+|send you.*dm|dm you)\b',' '.join(c.get('text','') for c in cues[-3:]),re.I),'Link variant contains an Instagram DM CTA')
    return errors,warnings

def film(spec):
    def finite(value,depth=0):
        require(depth<=24,'FilmSpec is nested too deeply')
        if isinstance(value,float):require(math.isfinite(value),'FilmSpec contains a non-finite number')
        if isinstance(value,dict):
            for v in value.values():finite(v,depth+1)
        elif isinstance(value,list):
            for v in value:finite(v,depth+1)
    finite(spec)
    require(spec.get('schemaVersion',1)==1,'Unsupported FilmSpec version')
    require(isinstance(spec.get('shots'),list) and 1<=len(spec['shots'])<=100,'Invalid shots')
    from beats import is_anchor
    for s in spec['shots']:
        require(s.get('type') in FEATURES,'Unsupported feature shot '+str(s.get('type')))
        if s.get('type')=='evolution' and len(s.get('images',[]))>1:require(len(s.get('at',[]))==len(s['images']) and all(is_anchor(v) for v in s['at']),'Anchor every evolution form to its spoken word')
        if s.get('type')=='button':require(is_anchor(s.get('tap_at')),'Anchor the button press to its spoken word')
        if s.get('type')=='bignum' and s.get('b'):require(is_anchor(s.get('swap')),'Anchor the number change to its spoken word')
        for field in ('tap_at','swap','strike','flame_at','climb_at'):
            if field in s:require(is_anchor(s[field]),'Tie the feature change to a measured spoken word: '+field)
        if isinstance(s.get('at'),list):require(all(v is None or is_anchor(v) for v in s['at']),'Use word anchors for feature keyframes')
    for who in ('him','her'):
        character(spec['characters'][who]);setting(spec['sets'][who])
    require(len(json.dumps(spec))<180000,'FilmSpec too large')
    for cue in spec.get('cues',[]):
        require(isinstance(cue.get('id'),str) and re.fullmatch(r'[A-Za-z0-9_-]{1,60}',cue['id']),'Invalid cue id')
    return spec
