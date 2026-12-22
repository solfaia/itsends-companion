'use strict';
const fs=require('fs'),path=require('path'),os=require('os');
const {spawnSync,spawn}=require('child_process');
const speech=require('./speech-models.cjs');
const MODELS=new Set(['tiny','tiny.en','base','base.en','small','small.en','medium','medium.en','large-v3','turbo']);
// 11 Dec 2026: the default general model is small (base missed too much); Luxembourgish gets its own model below.
const DEFAULT_MODEL='small';
// Automatic model updates download at up to 2 MB/s (16 Mbit/s): 780 MB in about 7 minutes, leaving room for a call.
const AUTO_BYTES_PER_SECOND=2*1024*1024;
function modelName(value){const model=value||DEFAULT_MODEL;if(!MODELS.has(model))throw Error('Choose tiny/base/small/medium (optional .en), large-v3 or turbo.');return model;}
function pythonPath(root){return path.join(root,'venv',process.platform==='win32'?'Scripts':'bin',process.platform==='win32'?'python.exe':'python');}
function run(command,args){const result=spawnSync(command,args,{stdio:'inherit',shell:false});if(result.error||result.status!==0)throw Error('Local transcription command failed: '+(result.error?.message||result.status));}
function readSettings(root){try{return JSON.parse(fs.readFileSync(path.join(root,'settings.json'),'utf8'));}catch{return null;}}

// Downloads and verifies the Luxembourgish model (speech-models.cjs). Prints progress in 10% steps.
async function installLuxembourgish(configDir,{apiUrl,fetchImpl,log=console.log,auto=false}={}){
 if(!apiUrl){log('Luxembourgish model: skipped (connect a profile first, then run setup-local-transcription again).');return speech.status(configDir);}
 const s=speech.status(configDir);if(s.installed){log('Luxembourgish model: ready ('+s.megabytes+' MB, verified).');return s;}
 log('Downloading '+s.label+' ('+s.megabytes+' MB, '+s.license+', credit: '+s.credit+'). Every file is checked against its SHA-256.');
 let last=-10;const result=await speech.install(configDir,{apiUrl,fetchImpl,bytesPerSecond:auto?AUTO_BYTES_PER_SECOND:undefined,onProgress:({percent})=>{if(percent>=last+10){last=percent-percent%10;log('  Luxembourgish model: '+last+'%');}}});
 log('Luxembourgish model: ready and verified.');return result;
}

// setup-local-transcription: tools + the general Whisper model + (by default) the Luxembourgish model.
// --no-luxembourgish skips it; --luxembourgish-only adds just that model to an existing setup.
async function setup(configDir,flags={}){
 const root=path.join(configDir,'local-transcription');
 fs.mkdirSync(root,{recursive:true,mode:0o700});
 if(flags['luxembourgish-only']){if(!readSettings(root))throw Error('Run setup-local-transcription first (it includes Luxembourgish).');const removed=speech.cleanup(configDir);if(removed.length)console.log('Removed older speech models: '+removed.join(', '));await installLuxembourgish(configDir,{...flags,auto:!!flags.auto});return;}
 const model=flags['renderer-only']?null:modelName(flags.model);
 const python=flags.python||(process.platform==='win32'?'python':'python3');
 run(python,['-c',"import sys; assert sys.version_info >= (3,9), 'Python 3.9+ required'"]);
 if(!fs.existsSync(pythonPath(root)))run(python,['-m','venv',path.join(root,'venv')]);
 if(flags.renderer)run(pythonPath(root),['-m','pip','install','numpy>=1.24,<3','Pillow>=10,<13']);
 if(model){
  // PyAV 19 removed metadata_errors; the released faster-whisper decoder still uses it.
  run(pythonPath(root),['-m','pip','install','faster-whisper==1.2.1','av==18.1.0']);
  run(pythonPath(root),[path.join(__dirname,'local-transcription.py'),'--model',model,'--cache',path.join(root,'models'),'--download']);
  const file=path.join(root,'settings.json');
  fs.writeFileSync(file,JSON.stringify({model,engine:'faster-whisper-1.2.1',device:'cpu',computeType:'int8',threads:threads(undefined,flags)},null,2)+'\n',{mode:0o600});fs.chmodSync(file,0o600);
  if(!flags['no-luxembourgish'])await installLuxembourgish(configDir,flags);
 }
 console.log(model?'Local transcription ready. Audio stays on this computer; setup downloaded Python packages and the speech models.':'Local renderer dependencies ready. No speech model was downloaded.');
}

function planFor(configDir,{model}={}){
 const root=path.join(configDir,'local-transcription'),settings=readSettings(root),name=modelName(model||settings?.model);
 const toolsInstalled=fs.existsSync(pythonPath(root))&&!!settings;
 let generalInstalled=false;try{generalInstalled=!!settings&&fs.readdirSync(path.join(root,'models')).some(d=>d.endsWith('faster-whisper-'+name));}catch{}
 return speech.downloadPlan(configDir,{model:name,toolsInstalled,generalInstalled,luxembourgish:true});
}

// After `itsends setup` connects a profile: start transcription setup in the background (nothing to wait for).
// Output goes to local-transcription/setup.log; check_companion_setup reports progress.
function startBackgroundSetup(configDir,{profile='default',node=process.execPath,script=path.join(__dirname,'index.cjs'),python,spawnImpl=spawn,spawnSyncImpl=spawnSync}={}){
 const root=path.join(configDir,'local-transcription');fs.mkdirSync(root,{recursive:true,mode:0o700});
 const plan=planFor(configDir);if(!plan.items.length)return {started:false,reason:'already_installed',plan};
 const check=spawnSyncImpl(python||(process.platform==='win32'?'python':'python3'),['-c','import sys,venv; assert sys.version_info >= (3,9)'],{shell:false});
 if(check.error||check.status!==0)return {started:false,reason:'python_missing',plan,next:'Install Python 3.9+ (python.org or `brew install python`), then run: itsends setup-local-transcription'};
 const log=fs.openSync(path.join(root,'setup.log'),'a',0o600);
 const child=spawnImpl(node,[script,'setup-local-transcription','--profile',profile,...(python?['--python',python]:[])],{detached:true,stdio:['ignore',log,log],shell:false});
 child.unref?.();fs.closeSync(log);
 fs.writeFileSync(path.join(root,'setup.json'),JSON.stringify({startedAt:new Date().toISOString(),pid:child.pid||null,plan},null,2)+'\n',{mode:0o600});
 return {started:true,plan,log:path.join(root,'setup.log')};
}
// When the companion starts (MCP), keep speech models current by itself: if local transcription is already set up
// (the person opted in) and this version lists a model that isn't installed, download it in the background, gently.
// New voice models arrive with companion updates; their files are pinned in the package, whose own SHA-256 the
// self-update checks, so nothing new is trusted. Skips when another download runs or the disk is nearly full.
function autoUpdateModels(configDir,{profile,node=process.execPath,script=path.join(__dirname,'index.cjs'),spawnImpl=spawn,freeBytes}={}){
 const root=path.join(configDir,'local-transcription');
 if(!readSettings(root))return {started:false,reason:'local_transcription_not_set_up'};
 const want=speech.missing(configDir);if(!want.length){const removed=speech.cleanup(configDir);return {started:false,reason:'current',removed};}
 try{const s=JSON.parse(fs.readFileSync(path.join(root,'setup.json'),'utf8'));if(s.pid){process.kill(s.pid,0);return {started:false,reason:'already_running'};}}catch{}
 const need=want.reduce((a,id)=>a+speech.spec(id).bytes,0)*1.5;
 let free=freeBytes;if(free===undefined){try{const st=fs.statfsSync(root);free=st.bavail*st.bsize;}catch{free=Infinity;}}
 if(free<need)return {started:false,reason:'low_disk',needMB:Math.round(need/1e6),freeMB:Math.round(free/1e6)};
 const log=fs.openSync(path.join(root,'setup.log'),'a',0o600);
 const child=spawnImpl(node,[script,'setup-local-transcription','--luxembourgish-only','--auto',...(profile?['--profile',profile]:[])],{detached:true,stdio:['ignore',log,log],shell:false});
 child.unref?.();fs.closeSync(log);
 fs.writeFileSync(path.join(root,'setup.json'),JSON.stringify({startedAt:new Date().toISOString(),pid:child.pid||null,auto:true,models:want},null,2)+'\n',{mode:0o600});
 return {started:true,models:want};
}
// For doctor / check_companion_setup: what's installed, what setup would still download, the last log lines.
function report(configDir){
 const root=path.join(configDir,'local-transcription'),settings=readSettings(root);let lastLog=null,running=false;
 try{lastLog=fs.readFileSync(path.join(root,'setup.log'),'utf8').trim().split('\n').slice(-3);}catch{}
 try{const s=JSON.parse(fs.readFileSync(path.join(root,'setup.json'),'utf8'));if(s.pid){process.kill(s.pid,0);running=true;}}catch{}
 return {configured:!!settings,generalModel:settings?.model||null,luxembourgish:speech.status(configDir),setupRunning:running,lastLog,stillToDownload:planFor(configDir),
  start:'itsends setup-local-transcription (or --luxembourgish-only to add just the Luxembourgish model)'};
}
// One processor stays free. A cloud computer may show more processors than it may use, so the allowed number counts:
// using three where two are allowed took three times as long (21 Dec 2026, docs/CUSTOMER_CLOUD.md). Nobody records or
// calls on a cloud computer, so with only two processors it uses both (5 s instead of 7 s for 31 s of English).
function allowedProcessors(){return os.availableParallelism?.()||os.cpus().length;}
function threads(allowed=allowedProcessors(),{cloud=false}={}){return cloud&&allowed===2?2:Math.max(1,Math.min(4,allowed-1));}
/** Finds the fastest number of processors for the Luxembourgish model and keeps it. Used by cloud-setup only. */
function measureThreads(configDir,sample,{spawnImpl=spawnSync,allowed=allowedProcessors(),timeoutMs=90000,model=speech.luxembourgishDir(configDir)}={}){
 const root=path.join(configDir,'local-transcription'),file=path.join(root,'settings.json');
 const settings=JSON.parse(fs.readFileSync(file,'utf8'));if(!model||allowed<2||settings.luxembourgish?.allowed===allowed)return settings;
 const r=spawnImpl(pythonPath(root),[path.join(__dirname,'local-transcription.py'),'--measure','--lb-model',model,'--cache',path.join(root,'models'),'--file',sample,'--threads',String(Math.min(4,allowed))],{encoding:'utf8',timeout:timeoutMs});
 const found=/^MEASURED (.+)$/m.exec(r.stdout||'');if(r.status!==0||!found)return settings;
 const next={...settings,luxembourgish:{allowed,...JSON.parse(found[1])}};
 fs.writeFileSync(file+'.tmp',JSON.stringify(next,null,2)+'\n',{mode:0o600});fs.renameSync(file+'.tmp',file);return next;
}
function transcribe(configDir,flags){const root=path.join(configDir,'local-transcription');if(!fs.existsSync(path.join(root,'settings.json')))throw Error('Run setup-local-transcription first.');const settings=JSON.parse(fs.readFileSync(path.join(root,'settings.json'),'utf8')),model=modelName(flags.model||settings.model);if(!flags.file||!flags.output)throw Error('Choose --file <saved audio/video> and --output <new transcript.json>.');if(fs.existsSync(path.resolve(flags.output)))throw Error('Output already exists; choose a new file.');run(pythonPath(root),[path.join(__dirname,'local-transcription.py'),'--model',model,'--cache',path.join(root,'models'),'--file',fs.realpathSync(flags.file),'--output',path.resolve(flags.output),'--speaker',flags.speaker||'speaker','--language',flags.language||'auto','--threads',String(settings.threads),...speech.pythonArgs(configDir)]);}
module.exports={setup,transcribe,threads,measureThreads,modelName,installLuxembourgish,startBackgroundSetup,autoUpdateModels,planFor,report,DEFAULT_MODEL,AUTO_BYTES_PER_SECOND};
