"""Local approval sheets for the same rig/sets used in final renders."""
from PIL import Image,ImageDraw
from pathlib import Path
from character import character
from acting import EMOTIONS,params
from mouthkit import SHAPES
from kit import font
from sets import shoot_spec
from spec import character as validate_character,setting

def sheets(spec,directory):
    from pathlib import Path
    validate_character(spec);out=Path(directory);out.mkdir(parents=True,exist_ok=True);paths={}
    for name,choices in [('poses',['type','talk','headhands','prop','cheer','leanback','point','shrug']),('emotions',list(EMOTIONS)),('visemes',list(SHAPES))]:
        cols=5 if name!='poses' else 4;w,h=320,390;rows=(len(choices)+cols-1)//cols
        image=Image.new('RGB',(cols*w,rows*h),(25,27,23));d=ImageDraw.Draw(image)
        for i,choice in enumerate(choices):
            tile=Image.new('RGBA',(w,h),(0,0,0,0));kw={}
            if name=='emotions':kw={k:v for k,v in params(choice).items() if k not in ('lx','ly')};kw['look']=(0,0)
            if name=='visemes':kw['vis']=dict(SHAPES[choice],smile=0,corner_l=0,corner_r=0)
            character(tile,w/2,h*.73,.46,pose=choice if name=='poses' else 'talk',spec=spec,**kw)
            image.paste(tile,(i%cols*w,i//cols*h),tile);d.text((i%cols*w+12,i//cols*h+h-35),choice,font=font('bold',20),fill=(234,220,188))
        path=out/(name+'.png');image.save(path);paths[name]=str(path)
    im=Image.new('RGBA',(600,700));character(im,300,500,.8,pose='talk',spec=spec,smile=.4);im.save(out/'portrait.png');paths['portrait']=str(out/'portrait.png')
    return paths

def camera_sheet(spec,path):
    setting(spec);names=['wide','medium','close','side','over'];out=Image.new('RGB',(1500,580),(20,24,20));d=ImageDraw.Draw(out)
    for i,name in enumerate(names):
        frame=Image.new('RGB',(1080,1920));shoot_spec(frame,spec,name);frame.save(Path(path).parent/('camera-'+name+'.png'));out.paste(frame.resize((280,500)),(i*300,0));d.text((i*300+8,520),name,font=font('bold',22),fill='white')
    out.save(path);return str(path)
