"""Animate the supplied logo, or its project-owned PNG frame sequence."""
import math
from PIL import Image,ImageOps
from explainer import asset,picture

def frame(root,brand,t,width,height):
    frames=brand.get('logoFrames',[])
    name=frames[int(t*30)%len(frames)] if frames else brand.get('assets',{}).get('logo')
    if not name:raise ValueError('Supply the real project logo')
    source=picture(str(asset(root,name)));size=max(1,int(width*(1+.018*math.sin(t*1.3))))
    return ImageOps.contain(source,(size,height)).rotate(2.2*math.sin(t*.7),Image.Resampling.BICUBIC,expand=True)
