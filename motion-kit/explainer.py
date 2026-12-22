"""Brand-aware typed feature scenes. Real project artwork, never lookalikes."""
import math
from functools import lru_cache
from pathlib import Path
from PIL import Image,ImageDraw,ImageFont,ImageOps
from kit import font
TEXT_LOG=[]
def rgb(h):return tuple(int(h[i:i+2],16) for i in (1,3,5))

def asset(root,name):
    p=(Path(root)/name).resolve();base=Path(root).resolve()
    if not p.is_relative_to(base) or p.suffix.lower() not in {'.png','.jpg','.jpeg','.webp'} or not p.is_file():raise ValueError('Missing/unsafe brand artwork: '+str(name))
    return p
@lru_cache(64)
def picture(path):
    with Image.open(path) as f:
        if f.width*f.height>30_000_000:raise ValueError('Brand image is too large')
        return f.convert('RGBA')

def label(img,value,x,y,size,max_width,role='feature',fill=(237,230,218),max_lines=4,anchor='mm'):
    value=str(value);f=font('round-heavy',size);lines=[];line=''
    for word in value.split():
        candidate=(line+' '+word).strip()
        if f.getlength(candidate)>max_width and line:lines.append(line);line=word
        else:line=candidate
    if line:lines.append(line)
    if len(lines)>max_lines:raise ValueError('Shorten on-screen text: '+value)
    d=ImageDraw.Draw(img)
    for i,line in enumerate(lines):
        wanted=size;actual=min(size,int(size*max_width/max(1,f.getlength(line))))
        if actual<wanted*.8:raise ValueError('Text shrinks more than 20%: '+line)
        ff=font('round-heavy',actual);yy=y+(i-(len(lines)-1)/2)*(size*1.25);box=d.textbbox((x,yy),line,font=ff,anchor=anchor)
        TEXT_LOG.append(dict(text=line,bounds=list(box),role=role,requested=wanted,actual=actual))
        d.text((x,yy),line,font=ff,fill=fill,anchor=anchor)

def app_icon(source,size,kind='ios'):
    import numpy as np
    from PIL import ImageFilter
    im=ImageOps.fit(source,(size,size));coords=np.linspace(-1,1,size);power=4.5 if kind=='ios' else 5.0
    alpha=np.clip((1-(abs(coords[:,None])**power+abs(coords[None,:])**power))*size*.5,0,1)
    mask=Image.fromarray((alpha*255).astype(np.uint8));im.putalpha(mask)
    if kind=='mac':
        out=Image.new('RGBA',(size,size));body=im.resize((int(size*.88),int(size*.88)));shadow=Image.new('RGBA',out.size);shadow.paste((0,0,0,100),(int(size*.06),int(size*.09),int(size*.94),int(size*.97)));out.alpha_composite(shadow.filter(ImageFilter.GaussianBlur(size*.025)));out.alpha_composite(body,(int(size*.06),int(size*.04)));return out
    return im

def art(img,path,box,mask=False):
    image=picture(str(path));w,h=box[2]-box[0],box[3]-box[1];image=app_icon(image,min(w,h)) if mask else ImageOps.contain(image,(w,h))
    img.paste(image,(round((box[0]+box[2]-image.width)/2),round((box[1]+box[3]-image.height)/2)),image)

def feature(img,shot,t,brand,root,cta,mode):
    W,H=img.size;d=ImageDraw.Draw(img);scale=W/1080 if H>W else H/1080
    accent=rgb(brand.get('accent','#E8A640'));cream=rgb(brand.get('text','#EDE6DA'));margin=W*.06
    # Content always fits the same safe region; landscape is recomposed.
    top=H*(.12 if H>W else .10);bottom=H*.68;center=H*.4
    label(img,'Illustration',W*.87,H*.105,max(14,round(21*scale)),W*.22,role='label',fill=(180,175,155),max_lines=1)
    kind=shot['type'];title=shot.get('title',shot.get('top',shot.get('sub','')))
    if title:label(img,title,W/2,top+H*.035,round(45*scale),W*.84,fill=cream,max_lines=2)
    if kind=='end':
        logo=brand.get('assets',{}).get('logo')
        if not logo:raise ValueError('End card needs the real project logo')
        from s_anim import frame as logo_frame
        im=logo_frame(root,brand,t,int(W*.24),int(H*.23))
        img.paste(im,(round(W/2-im.width/2),round(H*.26-im.height/2)),im)
        if W>H and mode!='keyword':
            # A native landscape composition, not a portrait film mounted on a panel.
            from s_anim import frame as logo_frame
            # Clear the centered logo already drawn above, using the same feature backdrop.
            from kit import backdrop
            img.paste(backdrop('hero'),(0,0))
            im=logo_frame(root,brand,t,int(W*.24),int(H*.30));img.paste(im,(round(W*.23-im.width/2),round(H*.40-im.height/2)),im)
            label(img,cta.get('linkLabel','Learn more'),W*.66,H*.30,58,W*.50,fill=accent,max_lines=2)
            label(img,brand.get('website',''),W*.66,H*.51,42,W*.50,fill=cream,max_lines=2)
            return
        if mode=='keyword':
            label(img,'Comment '+cta['keyword'].upper(),W/2,H*.42,round(65*scale),W*.84,fill=accent,max_lines=2)
            label(img,cta['guideTitle'],W/2,H*.51,round(32*scale),W*.80,fill=cream,max_lines=2)
            label(img,' · '.join(cta['guideWins']),W/2,H*.60,round(29*scale),W*.80,fill=cream,max_lines=3)
            label(img,'Sent to your DMs · '+cta['startOffer']['label'],W/2,H*.675,round(23*scale),W*.80,fill=cream,max_lines=1)
        else:
            label(img,cta.get('linkLabel','Learn more'),W/2,H*.44,round(62*scale),W*.84,fill=accent,max_lines=2)
            label(img,brand.get('website',''),W/2,H*.58,round(44*scale),W*.84,fill=cream,max_lines=2)
        return
    if kind in {'evolution','avatar','lineup','prestige','tribute','install'}:
        images=shot.get('images') or ([shot['image']] if shot.get('image') else [])
        if kind=='install':images=images or [brand.get('assets',{}).get('appIcon')]
        if not images or not all(images):raise ValueError('Shot '+kind+' needs actual project artwork')
        at=shot.get('at',[]);index=sum(t>=x for x in at)-1 if at else 0;index=max(0,min(len(images)-1,index));path=asset(root,images[index])
        art(img,path,(round(W*.18),round(H*.24),round(W*.82),round(H*.58)),mask=kind=='install')
        labels=shot.get('labels',[])
        if labels:label(img,labels[min(index,len(labels)-1)],W/2,H*.64,round(44*scale),W*.84,fill=accent,max_lines=1)
        return
    if kind=='bignum':
        label(img,shot.get('a',''),W/2,H*.35,round(135*scale),W*.86,fill=cream,max_lines=2)
        if shot.get('b') and t>=shot.get('swap',1.8):label(img,shot['b'],W/2,H*.55,round(115*scale),W*.86,fill=accent,max_lines=1)
        return
    if kind=='button':
        x0,y0,x1,y1=W*.15,H*.30,W*.85,H*.49;pressed=t>=shot.get('tap_at',1)
        d.rounded_rectangle((x0,y0,x1,y1),radius=int(32*scale),fill=accent if not pressed else (72,150,106))
        label(img,shot.get('label','Continue'),W/2,(y0+y1)/2,round(65*scale),W*.64,fill=(22,27,22),max_lines=2)
        label(img,shot.get('result','') if pressed else '',W/2,H*.60,round(43*scale),W*.82,fill=cream,max_lines=2);return
    rows=shot.get('rows') or shot.get('items') or shot.get('cards') or shot.get('habits') or []
    if not rows:rows=[shot.get('what') or shot.get('a') or shot.get('text') or shot.get('quote') or shot.get('label') or kind.replace('_',' ').title()]
    if len(rows)>6:raise ValueError('A feature card has more than six rows; split the scene')
    span=H*.39;rh=span/max(1,len(rows));base=H*.25
    for i,row in enumerate(rows):
        # Measured word anchors can reveal rows; no hidden background timer.
        at=shot.get('at',[])
        if isinstance(at,list) and i<len(at) and t<at[i]:continue
        value=' · '.join(map(str,row)) if isinstance(row,list) else row.get('label','') if isinstance(row,dict) else str(row)
        yy=base+i*rh;d.rounded_rectangle((margin,yy,W-margin,yy+rh*.88),radius=round(18*scale),fill=(32,37,30),outline=accent,width=max(1,round(scale)))
        label(img,value,W/2,yy+rh*.44,round(min(48*scale,rh*.30)),W*.80,fill=cream,max_lines=2)
    if shot.get('footer'):label(img,shot['footer'],W/2,H*.67,round(28*scale),W*.82,fill=accent,max_lines=1)
