"""One recorded film on the clock of a clip (25 Dec 2026), for clip-render.py and podcast-render.py.
A guest's film is what the line let through. Its picture changes its size (320, 640, 1280 points wide), freezes, starts late or
ends before the others. FFmpeg starts its whole filter graph over when a picture of another size comes in: the clip counted from
zero again, its picture ended early and no longer fitted the sound. ONE_GRAPH in front of the film's -i and picture() keep one
graph, where only scale and pad see the new size.
With -ss in front of -i the moment that was asked for is 0, and every picture and sound keeps its own time from there. Never
count from the first one that comes (setpts=PTS-STARTPTS): after a freeze that puts the whole film too early.
"""
ONE_GRAPH = ['-reinit_filter', '0']
def picture(w, h, color, delay=0, mirrored=False, scale=''):
 """Every picture whole, in the middle of w x h. A film that starts `delay` seconds later leaves its place empty until then; while it is
 frozen at the start, the first picture that comes is held. Lay it over something with overlay: that holds the last one."""
 return (f'scale={w}:{h}:force_original_aspect_ratio=decrease:eval=frame{scale},pad={w}:{h}:(ow-iw)/2:(oh-ih)/2:color={color}:eval=frame,setsar=1,'
  +('hflip,' if mirrored else '')+f'fps=30:start_time=0,tpad=start_duration={delay}:color={color}')
def sound(delay=0):
 """A voice at its own time: what is missing in front of it or inside it is silence."""
 return f'aresample=48000:async=1:first_pts=0,adelay={round(delay*1000)}:all=1,apad'
