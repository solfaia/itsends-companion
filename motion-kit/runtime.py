"""Explicit local installation. Public package/model downloads only, never provider keys."""
import os,sys,json,hashlib,subprocess,urllib.request,venv
os.environ['ORT_DISABLE_TELEMETRY'] = os.environ['HF_HUB_DISABLE_TELEMETRY'] = '1'  # before any speech library loads: no usage data to Microsoft or Hugging Face
from pathlib import Path
MANIFEST=json.loads((Path(__file__).parent/'runtime.json').read_text())
def setup(root):
    root=Path(root);root.mkdir(parents=True,exist_ok=True)
    target=root/'venv';venv.EnvBuilder(with_pip=True).create(target)
    python=target/('Scripts/python.exe' if sys.platform=='win32' else 'bin/python')
    subprocess.run([str(python),'-m','pip','install','-r',str(Path(__file__).parent/'requirements.txt')],check=True)
    for model in MANIFEST['models']:
        final=root/model['name']
        if final.is_file() and hashlib.sha256(final.read_bytes()).hexdigest()==model['sha256']:continue
        tmp=final.with_suffix('.download');h=hashlib.sha256();size=0
        try:
            with urllib.request.urlopen(model['url'],timeout=60) as response,tmp.open('wb') as out:
                while True:
                    block=response.read(1024*1024)
                    if not block:break
                    size+=len(block)
                    if size>model['maxBytes']:raise ValueError('Model download exceeds manifest size limit')
                    h.update(block);out.write(block)
                    print(json.dumps(dict(stage='download',file=model['name'],bytes=size)),flush=True)
            if h.hexdigest()!=model['sha256']:raise ValueError('Model checksum mismatch: '+model['name'])
            tmp.replace(final)
        finally:
            if tmp.exists():tmp.unlink()
    subprocess.run([str(python),'-c',"import sys;from faster_whisper import WhisperModel;WhisperModel('small',device='cpu',compute_type='int8',download_root=sys.argv[1])",str(root/'whisper-models')],check=True)
    (root/'installed.json').write_text(json.dumps(dict(version=MANIFEST['version'],python=str(python))))
    return dict(runtime=str(root),python=str(python),paidKeysRequired=False,offlineAfterSetup=True)
