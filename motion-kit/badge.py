"""Real brand badge assets only; no invented rank emblem."""
from explainer import asset,picture
from PIL import ImageOps

def badge(root,brand,rank,size):
    definition=brand.get('badges',{}).get(str(rank))
    if not definition or not definition.get('image'):raise ValueError('No verified brand badge for rank '+str(rank))
    return ImageOps.contain(picture(str(asset(root,definition['image']))),(size,size)),definition.get('name',str(rank))
