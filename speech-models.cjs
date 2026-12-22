'use strict';
// Local speech models the companion installs (11 Dec 2026, docs/LOCAL_TRANSCRIPTION_LUXEMBOURGISH.md).
// Every file is listed in speech-models.json with its size and SHA-256, comes from the itsends
// API (never a third-party mirror chosen at run time), is written privately, verified, and only then moved into place.
// A wrong or truncated file is discarded. An interrupted download resumes with a Range request.
// Safetensors/CTranslate2 weights are data, not code: nothing downloaded here is executed.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto');
const {Readable}=require('node:stream');
const {pipeline}=require('node:stream/promises');
const MANIFEST=require('./speech-models.json');
const LUXEMBOURGISH='itsends-lb-medium-v2-int8';
// Approximate sizes for the download plan an agent shows before anything starts (measured 11 Dec 2026, macOS arm64).
const WHISPER_MB={tiny:75,'tiny.en':75,base:145,'base.en':145,small:484,'small.en':484,medium:1530,'medium.en':1530,'large-v3':3090,turbo:1620};
const TOOLS_MB={download:110,disk:235};

function spec(id,models=MANIFEST.models){const m=models[id];if(!m)throw Error('Unknown speech model: '+id);return m;}
function modelDir(configDir,id=LUXEMBOURGISH){return path.join(configDir,'local-transcription','models',id);}
function modelBinary(m){return m.files.find(f=>f.name==='model.bin');}
function sha256File(file){return new Promise((resolve,reject)=>{const h=crypto.createHash('sha256');fs.createReadStream(file).on('data',d=>h.update(d)).on('end',()=>resolve(h.digest('hex'))).on('error',reject);});}
async function verified(file,{bytes,sha256}){try{if(fs.statSync(file).size!==bytes)return false;return await sha256File(file)===sha256;}catch{return false;}}

function status(configDir,id=LUXEMBOURGISH,models){
 const m=spec(id,models),dir=modelDir(configDir,id);let installed=false;
 try{const v=JSON.parse(fs.readFileSync(path.join(dir,'.verified.json'),'utf8'));installed=v.sha256===modelBinary(m).sha256&&m.files.every(f=>fs.statSync(path.join(dir,f.name)).size===f.bytes);}catch{}
 return {id,label:m.label,language:m.language,installed,path:dir,megabytes:Math.round(m.bytes/1e6),license:m.source.license,credit:m.source.author+' ('+m.source.repository+')'};
}
// The model dir to pass as --lb-model, or null when the Luxembourgish model is not installed and verified.
function luxembourgishDir(configDir){const s=status(configDir,LUXEMBOURGISH);return s.installed?s.path:null;}
// The measured number of processors only counts on a computer that may use as many as the one it was measured on.
function pythonArgs(configDir,allowed=os.availableParallelism?.()||os.cpus().length){
 const dir=luxembourgishDir(configDir);if(!dir)return [];
 let measured=null;try{measured=JSON.parse(fs.readFileSync(path.join(configDir,'local-transcription','settings.json'),'utf8')).luxembourgish;}catch{}
 return ['--lb-model',dir,...(measured?.allowed===allowed&&Number.isInteger(measured.threads)?['--lb-threads',String(measured.threads)]:[])];
}

// Node's own http(s) client, not fetch: undici asserted on a server closing a paused stream (11 Dec 2026 test).
function nodeGet(url,{headers={}}={}){return new Promise((resolve,reject)=>{const lib=url.startsWith('https:')?require('node:https'):require('node:http');
 const req=lib.get(url,{headers},res=>resolve({status:res.statusCode,headers:res.headers,body:res}));req.on('error',reject);req.setTimeout(60000,()=>req.destroy(Error('Download stalled for 60 s; run setup again to resume.')));});}
function downloadBase(apiUrl,id){
 let url;try{url=new URL(apiUrl);}catch{throw Error('A connected itsends profile is needed to download speech models.');}
 if(url.protocol!=='https:'&&!(url.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(url.hostname)))throw Error('Speech models download only over https.');
 return url.origin+'/api/models/'+id+'/';
}
async function fetchTo(url,target,file,{fetchImpl,tick,bytesPerSecond}){
 const part=target+'.download';let have=0;try{have=fs.statSync(part).size;}catch{}
 if(have>file.bytes){fs.rmSync(part,{force:true});have=0;}
 if(have<file.bytes){
  const response=await fetchImpl(url,{headers:have?{Range:'bytes='+have+'-'}:{}});
  if(require('./proxy.cjs').deniedBy(response.headers)){response.body?.destroy?.();throw require('./proxy.cjs').blockedError(new URL(url).hostname);}
  const resumed=have>0&&response.status===206;
  if(!(response.status===200||resumed)){response.body?.destroy?.();throw Error('Download failed ('+response.status+') for '+path.basename(target)+'. Run setup again to resume.');}
  if(!resumed)have=0;
  tick(have);let seen=have;
  // Automatic updates download gently (bytesPerSecond), so a call or upload on the same connection keeps its bandwidth.
  const began=Date.now();let sent=0;
  const counter=new (require('node:stream').Transform)({transform(chunk,_e,cb){seen+=chunk.length;sent+=chunk.length;if(seen>file.bytes)return cb(Error('Server sent more than expected for '+path.basename(target)));tick(chunk.length);
   const wait=bytesPerSecond?sent*1000/bytesPerSecond-(Date.now()-began):0;if(wait>5)setTimeout(()=>cb(null,chunk),wait);else cb(null,chunk);}});
  const body=typeof response.body?.getReader==='function'?Readable.fromWeb(response.body):response.body;
  await pipeline(body,counter,fs.createWriteStream(part,{flags:resumed?'a':'w',mode:0o600}));
 }else tick(have);
 if(!await verified(part,file)){fs.rmSync(part,{force:true});throw Error('Checksum mismatch for '+path.basename(target)+'; the download was discarded. Run setup again.');}
 fs.renameSync(part,target);
}
async function joinParts(target,file,partPaths){
 const tmp=target+'.join',out=fs.createWriteStream(tmp,{mode:0o600});
 for(const p of partPaths)await pipeline(fs.createReadStream(p),out,{end:false});
 await new Promise((resolve,reject)=>out.end(e=>e?reject(e):resolve()));
 if(!await verified(tmp,file)){fs.rmSync(tmp,{force:true});throw Error('The joined '+file.name+' does not match its checksum; parts were kept so setup can retry.');}
 fs.renameSync(tmp,target);for(const p of partPaths)fs.rmSync(p,{force:true});
}
// Downloads, verifies and installs one model. Safe to rerun: verified files are kept, partial files resume.
async function install(configDir,{id=LUXEMBOURGISH,apiUrl,fetchImpl=nodeGet,onProgress=()=>{},models,bytesPerSecond}={}){
 const m=spec(id,models),base=downloadBase(apiUrl,id),dir=modelDir(configDir,id);
 fs.mkdirSync(dir,{recursive:true,mode:0o700});
 if(fs.lstatSync(dir).isSymbolicLink())throw Error('The speech model folder must not be a symlink.');
 if(status(configDir,id,models).installed)return status(configDir,id,models);
 let done=0;const tick=n=>{if(n){done+=n;onProgress({done,total:m.bytes,percent:Math.min(100,Math.floor(done*100/m.bytes))});}};
 for(const f of m.files){
  const target=path.join(dir,f.name);
  if(await verified(target,f)){tick(f.bytes);continue;}
  if(!f.parts){await fetchTo(base+f.name,target,f,{fetchImpl,tick,bytesPerSecond});continue;}
  const parts=[];
  for(const p of f.parts){const t=path.join(dir,p.name);if(await verified(t,p))tick(p.bytes);else await fetchTo(base+p.name,t,p,{fetchImpl,tick,bytesPerSecond});parts.push(t);}
  await joinParts(target,f,parts);
 }
 fs.writeFileSync(path.join(dir,'.verified.json'),JSON.stringify({id,sha256:modelBinary(m).sha256,verifiedAt:new Date().toISOString()})+'\n',{mode:0o600});
 return status(configDir,id,models);
}
// Models this companion version lists that are not installed yet (new voice models arrive with companion updates).
function missing(configDir,models=MANIFEST.models){return Object.keys(models).filter(id=>!status(configDir,id,models).installed);}
// Removes itsends model folders a newer companion no longer lists (an old version of a model). Only our own
// "itsends-" folders: the general Whisper cache and anything else in models/ is never touched.
function cleanup(configDir,models=MANIFEST.models){
 const root=path.join(configDir,'local-transcription','models'),removed=[];let names=[];try{names=fs.readdirSync(root);}catch{return removed;}
 for(const name of names){if(!/^itsends-[a-z0-9-]+$/.test(name)||models[name])continue;const dir=path.join(root,name);if(fs.lstatSync(dir).isSymbolicLink()||!fs.lstatSync(dir).isDirectory())continue;fs.rmSync(dir,{recursive:true,force:true});removed.push(name);}
 return removed;
}
// What setup would download, before anything starts, so the person (or their agent) knows the size first.
function downloadPlan(configDir,{model='small',toolsInstalled=false,generalInstalled=false,luxembourgish=true}={}){
 const items=[];
 if(!toolsInstalled)items.push({what:'Transcription tools (faster-whisper, from PyPI)',downloadMB:TOOLS_MB.download,diskMB:TOOLS_MB.disk});
 if(!generalInstalled)items.push({what:'Whisper '+model+' (99 languages, from Hugging Face)',downloadMB:WHISPER_MB[model]||null,diskMB:WHISPER_MB[model]||null});
 const lb=status(configDir,LUXEMBOURGISH);
 if(luxembourgish&&!lb.installed)items.push({what:lb.label+' (from itsends, SHA-256 checked)',downloadMB:lb.megabytes,diskMB:lb.megabytes,license:lb.license,credit:lb.credit});
 const sum=k=>items.reduce((a,i)=>a+(i[k]||0),0);
 return {items,totalDownloadMB:sum('downloadMB'),totalDiskMB:sum('diskMB'),audioLeavesComputer:false,
  note:'Runs in the background after setup. Audio is transcribed on this computer; only the finished text goes to itsends when you import it.'};
}
module.exports={LUXEMBOURGISH,MANIFEST,spec,status,modelDir,luxembourgishDir,pythonArgs,install,downloadPlan,verified,missing,cleanup,sha256File,WHISPER_MB};
