"""Opt-in on-device saved-media transcription. Never calls an audio API."""
import argparse, json, os
os.environ['ORT_DISABLE_TELEMETRY'] = os.environ['HF_HUB_DISABLE_TELEMETRY'] = '1'  # before any speech library loads: no usage data to Microsoft or Hugging Face
from pathlib import Path
p = argparse.ArgumentParser()
p.add_argument('--model', default='base')
p.add_argument('--cache', type=Path, required=True)
p.add_argument('--download', action='store_true')
p.add_argument('--file', type=Path)
p.add_argument('--output', type=Path)
p.add_argument('--speaker', default='speaker')
p.add_argument('--language', default='auto')
p.add_argument('--threads', type=int, default=4)
p.add_argument('--lb-model', type=Path, help='verified itsends Luxembourgish model folder (speech-models.cjs)')
p.add_argument('--lb-threads', type=int, default=0, help='processors for the Luxembourgish model, measured by cloud-setup')
p.add_argument('--measure', action='store_true', help='find the fastest number of processors for the Luxembourgish model')
a = p.parse_args()
import re
from faster_whisper import WhisperModel
if a.measure:
    # For this large model more processors can be much slower: on a computer with four, two took 24 s, three 58 s and four
    # 120 s for the same text, while the small model showed nothing of it (21 Dec 2026). So the setup tries it with the
    # same model and the same fixed amount of work each time, and stops once one more processor makes it clearly slower.
    import time
    from faster_whisper.audio import decode_audio
    audio, seconds = decode_audio(str(a.file), sampling_rate=16000)[:128000], {}
    for n in range(min(2, a.threads), a.threads + 1):
        model = WhisperModel(str(a.lb_model), device='cpu', compute_type='int8', cpu_threads=n)
        began = time.perf_counter()
        list(model.transcribe(audio, language='lb', beam_size=5, temperature=0.0, max_new_tokens=48)[0])
        seconds[n] = round(time.perf_counter() - began, 2)
        if seconds[n] > 1.15 * min(seconds.values()):
            break
    print('MEASURED ' + json.dumps({'threads': min(seconds, key=seconds.get), 'seconds': seconds}))
    raise SystemExit(0)
# Luxembourgish (11 Dec 2026): stock Whisper gets ~94 of 100 words wrong and cannot even detect the language (it hears
# French, German or English), so a take marked lb uses the LuxASR-trained model when setup installed it. The silence
# filter stops it inventing words on trailing silence; its "d' Leit" spelling is joined to "d'Leit".
lux = (not a.download and a.language == 'lb' and a.lb_model is not None and (a.lb_model / 'model.bin').is_file())
glue = (lambda t: re.sub(r"(?<![\w])([dD]['\u2019])[ \t]+(?=\w)", r"\1", t)) if lux else (lambda t: t)
# Only explicit setup downloads. Later transcription fails if the selected model is absent.
model = WhisperModel(str(a.lb_model) if lux else a.model, device='cpu', compute_type='int8', cpu_threads=(lux and a.lb_threads) or a.threads,
                     download_root=None if lux else str(a.cache), local_files_only=not a.download)
engine = 'local-faster-whisper-itsends-lb-medium-v2-int8' if lux else 'local-faster-whisper-' + a.model
if not a.download:
    if not a.file or not a.output:
        p.error('--file and --output required')
    # Every finished sentence is saved beside the output. A job that is cut off (21 Dec 2026: cloud computers pause, and
    # an hour of Luxembourgish takes longer than an hour) carries on after the last one instead of starting again.
    from faster_whisper.audio import decode_audio
    RATE = 16000
    audio = decode_audio(str(a.file), sampling_rate=RATE)
    total = len(audio) / RATE
    job = {'source': a.file.name, 'samples': len(audio), 'engine': engine, 'asked': a.language, 'speaker': a.speaker}
    progress = a.output.with_name(a.output.name + '.progress')
    done, heard = [], None
    try:
        lines = progress.read_text(encoding='utf-8').split('\n')
        head = json.loads(lines[0])
        if head['job'] == job:
            heard = head['language']
            # The text after the last line break is a sentence that was being written when the job stopped.
            done = [json.loads(line) for line in lines[1:-1]]
    except (OSError, ValueError, KeyError, TypeError):
        done, heard = [], None
    start = done[-1]['end'] if done else 0.0
    language = heard or (None if a.language == 'auto' else a.language)
    segments = []
    if total - start > 0.2:
        segments, info = model.transcribe(audio[int(start * RATE):], word_timestamps=True, beam_size=5,
            language=language, condition_on_previous_text=False, vad_filter=lux)
        language = info.language
    data = {'schemaVersion': 1, 'speaker': a.speaker, 'source': a.file.name,
            'engine': engine, 'language': language,
            'filler_cutting_supported': False, 'wordTimestamps': True, 'segments': done}
    a.output.parent.mkdir(parents=True, exist_ok=True)
    keep = progress.with_name(progress.name + '.new')
    with keep.open('w', encoding='utf-8') as f:
        os.chmod(keep, 0o600)
        f.write(''.join(json.dumps(line, ensure_ascii=False) + '\n' for line in [{'job': job, 'language': language}, *done]))
    os.replace(keep, progress)
    with progress.open('a', encoding='utf-8') as f:
        for seg in segments:
            data['segments'].append({'start': seg.start + start, 'end': seg.end + start, 'text': glue(seg.text),
                'words': [{'word': w.word, 'start': w.start + start, 'end': w.end + start,
                           'probability': w.probability, 'speaker': a.speaker,
                           'is_filler': False} for w in seg.words or []]})
            f.write(json.dumps(data['segments'][-1], ensure_ascii=False) + '\n')
            f.flush()
            print('TRANSCRIBE_PROGRESS %.0f %.0f' % (data['segments'][-1]['end'], total), flush=True)
    data['text'] = ''.join(s['text'] for s in data['segments']).strip()
    if a.output.exists():
        raise FileExistsError(str(a.output))
    # Written beside the target and moved in one step: an interrupted computer never leaves half a transcript behind.
    part = a.output.with_name(a.output.name + '.part-' + str(os.getpid()))
    with part.open('w', encoding='utf-8') as f:
        os.chmod(part, 0o600)
        json.dump(data, f, ensure_ascii=False, indent=2)
        f.write('\n')
    os.replace(part, a.output)
    progress.unlink(missing_ok=True)
    print('Saved local word transcript: ' + str(a.output))
