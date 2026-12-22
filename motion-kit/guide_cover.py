"""Cast cover for a real topic guide; output is passed to the existing PDF kit."""
from pathlib import Path
from PIL import Image,ImageDraw
from character import character
from explainer import art,asset,label

def cover(spec,root,output):
    brand=spec['brand'];cta=spec['cta'];im=Image.new('RGB',(1080,1280),(20,28,22));logo=asset(root,brand['assets']['logo']);art(im,logo,(400,70,680,310))
    label(im,'FREE GUIDE · you commented '+cta['keyword'].upper(),540,380,30,930,max_lines=2)
    label(im,cta['guideTitle'],540,550,65,920,max_lines=3)
    label(im,' · '.join(cta['guideWins']),540,710,34,900,max_lines=3)
    for x,who in [(310,'him'),(770,'her')]:character(im,x,1120,.8,pose='talk',spec=spec['characters'][who],smile=.7)
    im.save(output);return str(output)
