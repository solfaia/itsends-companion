"""Story guardrails and deterministic acting choices."""
from spec import check_script
CAMERAS=['medium','close','side','wide','over']
def direct(spec):
    last={};result=[]
    for i,c in enumerate(spec['cues']):
        c=dict(c);pointing=c.get('voiceover') or c.get('text','').lower().startswith(('look','see ','watch '))
        if not c.get('cam') and not pointing and not c.get('closing_card'):
            camera=next(x for x in CAMERAS if x!=last.get(c['speaker']));last[c['speaker']]=camera
            c['cam']=[dict(camera=camera,pose=['talk','point' if c['speaker']==spec['roles']['fix'] else 'prop',.3],perf=[[0,c.get('emotion','curious')],[.7,c.get('settle','warm')]],until=1 if c.get('keep') or c.get('bridge') or len(c['text'].split())<=8 else .35)]
        if pointing:c.pop('cam',None)
        if c.get('bridge'):c['keep']=True
        result.append(c)
    return result

def balance(timeline,target=.48):
    # The constraint compiler owns cuts. Balancing never edits protected beats.
    duration=timeline[-1]['end'] if timeline else 0
    fraction=sum(s['end']-s['start'] for s in timeline if s['kind']=='presenter')/max(duration,.001)
    return dict(fraction=fraction,target=target,warning=None if .35<=fraction<=.60 else 'Review cast/feature balance; protected beats were preserved')
