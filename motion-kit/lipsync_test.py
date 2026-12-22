"""Short with-sound excerpt, using the approved production timeline."""
from make_film import make

def lipsync_test(build,start,end,approved,ffmpeg,ffprobe,workers=2):
    if not 0<=start<end or end-start>20:raise ValueError('Choose a stretch of at most 20 seconds')
    return make(build,approved,ffmpeg,ffprobe,workers,start,end)
