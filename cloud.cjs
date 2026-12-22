'use strict';
// itsends on a customer's own cloud computer (21 Dec 2026, docs/CUSTOMER_CLOUD.md): Claude Code, Codex, Grok.
//
// cloud-setup  prepares the computer in one command and can be run again at any time: what is healthy stays, what is
//              missing is installed, an interrupted model download carries on. It never needs an account or a key.
// cloud-check  proves it with real work: transcribes two short openly licensed recordings, renders captioned clips
//              through the normal clip pipeline, checks every file and says how long it took.
// The transcription and rendering run on the customer's cloud computer. Nothing here calls a paid itsends or provider
// media service, and there is no fallback to one.
const fs=require('node:fs'),fsp=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const {spawn,spawnSync}=require('node:child_process');
// Loaded when first needed: every start of the companion reads this file, few of them touch the speech models.
const speech=()=>require('./speech-models.cjs');
const VERSION=require('./package.json').version;

const STATE='cloud.json';
const PROVIDERS={claude:'Claude Code',codex:'Codex',grok:'Grok'};
// Every address the setup and the daily work use, next to the provider's package manager list. Taken from the traffic of
// a full setup through a restricted test network on 21 Dec 2026 (docs/CUSTOMER_CLOUD.md). Hugging Face chooses the last
// one by region and may change it, so the setup asks first and names whatever address is really needed.
const DOMAINS=['itsends.app','api.itsends.app','huggingface.co','us.aws.cdn.hf.co'];
const PACKAGES=/(^|\.)(pypi\.org|pythonhosted\.org|npmjs\.org|ubuntu\.com|debian\.org)$/;
const APT={ffmpeg:'ffmpeg',zip:'zip',unzip:'unzip',font:'fonts-dejavu-core',python:'python3',venv:'python3-venv'};
// Disk use in MB, rounded up from full setups on Ubuntu 24.04 and Debian 13 on 21 Dec 2026 (docs/CUSTOMER_CLOUD.md):
// about 420 for the system packages and 300 for the Python tools. The rest is room for the first video.
const DISK_MB={packages:520,tools:360,spare:700};
const BLOCK=['<!-- itsends:start -->','<!-- itsends:end -->'];

const say=(quiet,text)=>{if(!quiet)console.log(text);};
const exists=file=>{try{fs.accessSync(file);return true;}catch{return false;}};
function state(configDir){try{return JSON.parse(fs.readFileSync(path.join(configDir,STATE),'utf8'));}catch{return null;}}
function saveState(configDir,change){
 fs.mkdirSync(configDir,{recursive:true,mode:0o700});const file=path.join(configDir,STATE),next={...(state(configDir)||{}),...change};
 fs.writeFileSync(file+'.tmp',JSON.stringify(next,null,2)+'\n',{mode:0o600});fs.renameSync(file+'.tmp',file);return next;
}
function active(configDir,env=process.env){return env.ITSENDS_CLOUD==='1'||Boolean(state(configDir));}
function provider(configDir,flags={},env=process.env){
 const asked=typeof flags.for==='string'?flags.for.toLowerCase():null;
 if(asked){if(!PROVIDERS[asked])throw Error('Use --for claude, codex or grok.');return asked;}
 return state(configDir)?.provider||(env.CLAUDE_CODE_REMOTE==='true'?'claude':null);
}
/** Where a job ran, saved in each delivery: the customer's own computer or their own cloud computer. */
function where(configDir,env=process.env){
 return active(configDir,env)?{ranOn:'customer_cloud_computer',provider:provider(configDir,{},env)||'other',companion:VERSION}:{ranOn:'customer_computer',companion:VERSION};
}
function signInHelp(name){
 const key='a key from itsends → Connections → AI agents';
 const never=' Never paste the key into a chat.';
 if(name==='claude')return 'In your Claude Code environment settings, add a network secret for api.itsends.app with '+key+', then start a new session.'+never;
 if(name==='codex')return 'In your Codex environment settings, add a network secret named ITSENDS_KEY for api.itsends.app with '+key+', then start a new task.'+never;
 if(name==='grok')return 'Add '+key+' as a secret named ITSENDS_KEY in the settings of your Grok computer or agent, then start again.'+never;
 return 'Add '+key+' as a secret named ITSENDS_KEY in this computer\'s settings.'+never;
}

// ---------------------------------------------------------------------------------------------------- the computer
function freeBytes(folder){let at=folder;while(!exists(at)&&path.dirname(at)!==at)at=path.dirname(at);try{const s=fs.statfsSync(at);return s.bavail*s.bsize;}catch{return Infinity;}}
function computer(configDir){
 let system=os.type();try{system=/^PRETTY_NAME="?([^"\n]+)/m.exec(fs.readFileSync('/etc/os-release','utf8'))?.[1]||system;}catch{}
 return {system,architecture:os.arch(),processors:os.availableParallelism?.()||os.cpus().length,memoryGB:+(os.totalmem()/1e9).toFixed(1),freeDiskGB:+(freeBytes(configDir)/1e9).toFixed(1),node:process.versions.node};
}
function canInstall(spawnImpl=spawnSync){
 const ok=(cmd,args)=>{const r=spawnImpl(cmd,args,{stdio:'ignore',timeout:15000});return !r.error&&r.status===0;};
 if(!ok('apt-get',['--version']))return null;
 if(process.getuid?.()===0)return [];
 return ok('sudo',['-n','true'])?['sudo','-n']:null;
}
function missingPackages(configDir,{doctor=require('./local-dependencies.cjs').doctor,spawnImpl=spawnSync}={}){
 const report=doctor(configDir),need=[];
 if(!report.media.ready)need.push(APT.ffmpeg);
 for(const item of report.archive)if(!item.available)need.push(APT[item.command]);
 if(!report.captionFont)need.push(APT.font);
 const python=spawnImpl('python3',['-c','import sys,venv,ensurepip; assert sys.version_info >= (3,9)'],{stdio:'ignore',timeout:15000});
 if(python.error||python.status!==0)need.push(APT.python,APT.venv);
 return {need,report};
}
// Runs one tool with its output in the setup log. A blocked address is named instead of a wall of text.
function run(command,args,{log,env=process.env,signal}={}){
 return new Promise((resolve,reject)=>{
  const out=fs.openSync(log,'a',0o600);let from=0;try{from=fs.fstatSync(out).size;}catch{}
  const child=spawn(command,args,{env,shell:false,detached:true,stdio:['ignore',out,out]});fs.closeSync(out);
  const stop=()=>{try{process.kill(-child.pid,'SIGTERM');}catch{}};signal?.addEventListener('abort',stop,{once:true});
  child.once('error',error=>{signal?.removeEventListener('abort',stop);reject(error);});
  child.once('exit',code=>{
   signal?.removeEventListener('abort',stop);if(code===0)return resolve();if(signal?.aborted)return reject(signal.reason);
   let text='';try{const handle=fs.openSync(log,'r'),size=fs.fstatSync(handle).size-from,part=Buffer.alloc(Math.min(size,20000));fs.readSync(handle,part,0,part.length,from+size-part.length);fs.closeSync(handle);text=part.toString('utf8');}catch{}
   reject(explain(command,code,text,log));
  });
 });
}
const BLOCKED=/host_not_allowed|Tunnel connection failed: 40[37]|response 40[37]|40[37] +(?:Forbidden|Blocked|Proxy)/i;
function notAllowed(hosts){
 const error=Error('This cloud computer is not allowed to reach '+(hosts.length?hosts.slice(0,8).join(', '):'an address the setup needs')+'. In its network settings allow package managers and these domains: '+[...new Set([...DOMAINS,...hosts.filter(h=>!PACKAGES.test(h))])].join(', ')+'. Then run the setup again.');
 error.code='HOST_BLOCKED';error.hosts=hosts;return error;
}
// Asks every address the setup needs before anything is downloaded, so all blocked ones are named together at once.
// The general model's large file sits behind a redirect to a file host that Hugging Face picks by region.
async function blockedAddresses(urls,{get=headOnly}={}){
 const blocked=new Set(),ask=async(url,hops=3)=>{
  let answer;try{answer=await get(url);}catch(error){if(error.code==='HOST_BLOCKED')blocked.add(error.host||new URL(url).hostname);return;}
  if(answer.denied){blocked.add(new URL(url).hostname);return;}
  if(hops&&answer.location)await ask(new URL(answer.location,url).href,hops-1);
 };
 await Promise.all(urls.map(url=>ask(url)));return [...blocked];
}
function headOnly(url){
 return new Promise((resolve,reject)=>{
  const request=require('node:https').request(url,{method:'HEAD',headers:{'user-agent':'itsends-companion'}},response=>{response.resume();resolve({denied:require('./proxy.cjs').deniedBy(response.headers),location:response.headers.location});});
  request.setTimeout(15000,()=>request.destroy(Error('No answer from '+new URL(url).hostname+'.')));request.once('error',reject);request.end();
 });
}
function explain(command,code,text,log){
 if(BLOCKED.test(text)){
  // Only addresses on the refused lines: the log also names many that worked.
  const refused=text.split('\n').filter(line=>BLOCKED.test(line)).join('\n');
  const hosts=[...new Set((refused.match(/(?:https?:\/\/|host=')([a-z0-9.-]+\.[a-z]{2,})/gi)||[]).map(h=>h.replace(/^https?:\/\/|^host='/i,'')))];
  const error=notAllowed(hosts);
  error.code='HOST_BLOCKED';return error;
 }
 if(/No space left on device|ENOSPC/i.test(text))return Object.assign(Error('The disk is full. Free some space, then run the setup again; finished downloads are kept.'),{code:'ENOSPC'});
 return Error(path.basename(command)+' stopped ('+code+'). '+text.trim().split('\n').slice(-3).join(' ').slice(-500)+' Full log: '+log);
}
async function retry(work,{tries=3,signal,waitMs=3000}={}){
 for(let n=1;;n++){try{return await work();}catch(error){
  if(n>=tries||signal?.aborted||['HOST_BLOCKED','ENOSPC'].includes(error.code)||/Checksum mismatch/.test(error.message)&&n>1)throw error;
  await new Promise(resolve=>setTimeout(resolve,waitMs*n));
 }}
}

// ------------------------------------------------------------------------------------------- the companion's own home
async function installSelf({home=require('./self-update.cjs').home(),source=__dirname}={}){
 const versions=path.join(home,'versions'),target=path.join(versions,VERSION);
 const real=p=>{try{return fs.realpathSync(p);}catch{return path.resolve(p);}};
 if(real(source)!==real(target)){
  await fsp.mkdir(versions,{recursive:true});const work=await fsp.mkdtemp(path.join(home,'.setup-')),copy=path.join(work,'package');
  try{
   await fsp.cp(source,copy,{recursive:true,dereference:true,filter:file=>!path.relative(source,file).split(path.sep).includes('node_modules')});
   await fsp.rm(target,{recursive:true,force:true});await fsp.rename(copy,target);
  }finally{await fsp.rm(work,{recursive:true,force:true});}
 }
 const {current}=await require('./self-update.cjs').pointCurrent(home,target);
 return path.join(current,'index.cjs');
}
// A small command on the PATH. An unrelated program with the same name is never replaced.
function writeLauncher(entry,{folders,node=process.execPath}={}){
 const quote=v=>"'"+v.replace(/'/g,"'\\''")+"'",mark='# itsends companion, written by cloud-setup';
 const text='#!/bin/sh\n'+mark+'\nnode='+quote(node)+'\n[ -x "$node" ] || node=node\nexec "$node" '+quote(entry)+' "$@"\n';
 for(const folder of folders||['/usr/local/bin',path.join(os.homedir(),'.local','bin')]){
  const file=path.join(folder,'itsends');
  try{
   if(folder.startsWith(os.homedir()))fs.mkdirSync(folder,{recursive:true});
   if(exists(file)&&!fs.readFileSync(file,'utf8').includes(mark))continue;
   fs.writeFileSync(file+'.tmp-'+process.pid,text,{mode:0o755});fs.chmodSync(file+'.tmp-'+process.pid,0o755);fs.renameSync(file+'.tmp-'+process.pid,file);
   return {file,onPath:(process.env.PATH||'').split(path.delimiter).includes(folder)};
  }catch{}
 }
 return null;
}
// Tells the customer's AI how to use itsends here: a skill where each assistant looks for skills, and for Claude Code a
// short note in its user instructions. Text around the marked note stays as it is.
function writeInstructions(name,{home=os.homedir(),command='itsends'}={}){
 const skill=guide(command),written=[];
 const save=(file,text)=>{fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,text);written.push(file);};
 if(name==='claude'||!name&&exists(path.join(home,'.claude')))save(path.join(home,'.claude','skills','itsends','SKILL.md'),skill);
 if(name!=='claude')save(path.join(home,'.agents','skills','itsends','SKILL.md'),skill);
 const note=name==='claude'?path.join(home,'.claude','CLAUDE.md'):name==='codex'?path.join(home,'.codex','AGENTS.md'):null;
 if(note){
  const block=BLOCK[0]+'\nitsends (video clips, captions, calendar and posting) is installed on this computer. For anything about itsends, videos, clips or posts, first run `'+command+' cloud-guide` and follow it.\n'+BLOCK[1];
  let text='';try{text=fs.readFileSync(note,'utf8');}catch{}
  const from=text.indexOf(BLOCK[0]),to=text.indexOf(BLOCK[1]);
  save(note,from>=0&&to>from?text.slice(0,from)+block+text.slice(to+BLOCK[1].length):(text.trim()?text.trimEnd()+'\n\n':'')+block+'\n');
 }
 return written;
}
function guide(command='itsends'){return fs.readFileSync(path.join(__dirname,'cloud-skill.md'),'utf8').replaceAll('{{itsends}}',command);}

// ---------------------------------------------------------------------------------------------------------- the models
// The general model comes from Hugging Face, whose cache names each large file by its SHA-256. A cut-off or altered
// file is removed so the next run fetches it again. The source and checksum are kept in cloud.json.
function generalFiles(configDir,model){
 const root=path.join(configDir,'local-transcription','models'),files=[];let folders=[];
 try{folders=fs.readdirSync(root).filter(n=>n.endsWith('faster-whisper-'+model));}catch{}
 for(const folder of folders){let revisions=[];try{revisions=fs.readdirSync(path.join(root,folder,'snapshots'));}catch{}
  for(const revision of revisions){const file=path.join(root,folder,'snapshots',revision,'model.bin');if(exists(file))files.push({repository:folder.replace(/^models--/,'').replace('--','/'),revision,file});}}
 return files;
}
async function generalModel(configDir,model){
 const found=generalFiles(configDir,model)[0];if(!found)return null;
 const real=fs.realpathSync(found.file),expected=path.basename(real),sha256=await speech().sha256File(real),named=/^[a-f0-9]{64}$/.test(expected);
 if(named&&expected!==sha256){fs.rmSync(real,{force:true});fs.rmSync(found.file,{force:true});throw Error('The speech model file was damaged and has been removed. Run the setup again to download it.');}
 return {model,repository:found.repository,revision:found.revision,sha256,bytes:fs.statSync(real).size,checked:named};
}
function ready(configDir,{model,luxembourgish}){
 const report=require('./local-dependencies.cjs').doctor(configDir);
 const settings=(()=>{try{return JSON.parse(fs.readFileSync(path.join(configDir,'local-transcription','settings.json'),'utf8'));}catch{return null;}})();
 const general=settings?.model===model&&report.transcription.installed&&generalFiles(configDir,model).length>0;
 const lux=speech().status(configDir).installed;
 return {report,media:report.deliveryReady,renderer:report.renderReady,speech:general,luxembourgish:lux,all:report.deliveryReady&&report.renderReady&&general&&(lux||!luxembourgish)};
}

// Leaving Luxembourgish out is only suggested when the rest then fits.
function noRoom(needed,free,optional){
 const gb=mb=>(mb/1000).toFixed(1)+' GB',smaller=needed-optional;
 return Object.assign(Error('Not enough free space: the setup needs about '+gb(needed)+' and this computer has '+gb(free)+' free.'+(optional&&free>=smaller?' Without Luxembourgish it needs '+gb(smaller)+': add --no-luxembourgish.':' Free some space or choose a larger computer.')),{code:'ENOSPC'});
}

/** Prepares this cloud computer. Returns a plain report; throws one sentence when something needs a person. */
async function setup(configDir,flags={},{apiUrl,platform=process.platform}={}){
 if(platform!=='linux')throw Error('cloud-setup prepares a cloud computer (Linux). On your own computer run: itsends setup');
 const quiet=Boolean(flags.json),began=Date.now(),name=provider(configDir,flags),model=require('./local-transcription.cjs').modelName(flags.model);
 const luxembourgish=!flags['no-luxembourgish'],limit=flags['time-limit']===undefined?null:Number(flags['time-limit']);
 if(limit!==null&&!(limit>=10&&limit<=3600))throw Error('--time-limit is a number of seconds between 10 and 3600.');
 const timings={},timed=async(key,work)=>{const at=Date.now();try{return await work();}finally{timings[key]=Math.round((Date.now()-at)/1000);}};
 saveState(configDir,{provider:name,companion:VERSION,startedAt:new Date().toISOString(),finishedAt:null});
 const log=path.join(configDir,'cloud-setup.log');fs.writeFileSync(log,'',{mode:0o600});

 const entry=await installSelf();
 if(!process.env.ITSENDS_SETUP_UPDATED&&!flags['no-update']){
  const update=await require('./self-update.cjs').update({},{version:VERSION,runningDir:__dirname}).catch(()=>null);
  if(update?.status==='installed'){
   say(quiet,'A newer itsends companion ('+update.published+') is out; continuing with it.');
   const again=spawnSync(process.execPath,[entry,...process.argv.slice(2)],{stdio:'inherit',env:{...process.env,ITSENDS_SETUP_UPDATED:'1'}});
   process.exitCode=again.status??1;return null;
  }
 }
 const launcher=writeLauncher(entry),command=launcher?.onPath?'itsends':launcher?.file||'node '+entry;
 writeInstructions(name,{command});
 say(quiet,'✓ itsends companion '+VERSION);

 const stop=new AbortController(),expired=Object.assign(Error('time limit'),{code:'TIME_LIMIT'});
 const timer=limit&&setTimeout(()=>stop.abort(expired),Math.max(1000,limit*1000-(Date.now()-began)));
 const before=ready(configDir,{model,luxembourgish});
 let failure=null;
 if(!before.all){
  const {need}=missingPackages(configDir);
  const addresses=[...(before.renderer&&before.report.transcription.installed?[]:['https://pypi.org/simple/pip/','https://files.pythonhosted.org/']),
   ...(before.speech?[]:['https://huggingface.co/Systran/faster-whisper-'+model+'/resolve/main/model.bin']),
   ...(luxembourgish&&!before.luxembourgish&&apiUrl?[new URL('/api/edition',apiUrl).href]:[])].filter(url=>url.startsWith('https:'));
  const blocked=await blockedAddresses(addresses);if(blocked.length)throw notAllowed(blocked);
  const megabytes=(need.length?DISK_MB.packages:0)+(before.renderer&&before.report.transcription.installed?0:DISK_MB.tools)+(before.speech?0:speech().WHISPER_MB[model])+(luxembourgish&&!before.luxembourgish?2*speech().status(configDir).megabytes:0)+DISK_MB.spare;
  const free=freeBytes(configDir)/1e6;
  if(free<megabytes)throw noRoom(megabytes,free,luxembourgish&&!before.luxembourgish?2*speech().status(configDir).megabytes:0);
  const tools=async()=>{
   if(need.length){
    const admin=canInstall();
    if(!admin)throw Error('This computer needs '+need.join(', ')+' and does not let itsends install them. Install them with its package manager, then run the setup again.');
    say(quiet,'… installing '+need.join(', '));
    const proxies=Object.fromEntries(['http_proxy','https_proxy','no_proxy'].map(k=>[k,process.env[k]||process.env[k.toUpperCase()]]).filter(([,v])=>v));
    const apt=args=>{const [first,...rest]=[...admin,'env','DEBIAN_FRONTEND=noninteractive',...Object.entries(proxies).map(e=>e.join('=')),'apt-get',...args];return run(first,rest,{log});};
    // One unreachable extra source must not stop the setup: only the install itself decides. apt is never cut off midway.
    await timed('packages',async()=>{await apt(['update','-qq']).catch(()=>{});await retry(()=>apt(['install','-y','-qq','--no-install-recommends','-o','DPkg::Lock::Timeout=60',...need]));await apt(['clean']).catch(()=>{});});
   }
   if(stop.signal.aborted)throw stop.signal.reason;
   say(quiet,'✓ FFmpeg, caption font and ZIP tools');
   if(!(before.renderer&&before.speech)){
    say(quiet,'… installing the caption renderer and speech tools, with the "'+model+'" speech model (about '+speech().WHISPER_MB[model]+' MB)');
    const env={...process.env,PIP_NO_CACHE_DIR:'1',PIP_DISABLE_PIP_VERSION_CHECK:'1',HF_HUB_DISABLE_TELEMETRY:'1',HF_HUB_DISABLE_XET:'1'};
    // An image update can take the Python folder's base away. A folder that no longer starts is rebuilt; models stay.
    const venv=path.join(configDir,'local-transcription','venv');
    if(exists(venv)&&spawnSync(path.join(venv,'bin','python'),['-c','import pip'],{stdio:'ignore',timeout:20000}).status!==0)fs.rmSync(venv,{recursive:true,force:true});
    await timed('speechTools',()=>retry(async()=>{await run(process.execPath,[path.join(__dirname,'index.cjs'),'setup-local','--with-renderer','--with-transcription','--no-luxembourgish','--cloud','--model',model],{log,env,signal:stop.signal});await generalModel(configDir,model);},{signal:stop.signal}));
   }
   say(quiet,'✓ Caption renderer and speech recognition');
  };
  const lux=async()=>{
   if(!luxembourgish||before.luxembourgish)return;
   const s=speech().status(configDir);say(quiet,'… downloading '+s.label+' ('+s.megabytes+' MB, credit: '+s.credit+')');
   await timed('luxembourgish',()=>retry(()=>speech().install(configDir,{apiUrl}),{signal:stop.signal}));
   say(quiet,'✓ Luxembourgish speech recognition');
  };
  const deadline=new Promise((_,reject)=>stop.signal.addEventListener('abort',()=>reject(stop.signal.reason),{once:true}));
  const toolsDone=tools(),results=await Promise.allSettled([toolsDone,lux()].map(work=>Promise.race([work,deadline])));
  // The package manager may still be finishing: leaving it halfway would break the next run.
  if(stop.signal.aborted)await toolsDone.catch(()=>{});
  const errors=results.filter(r=>r.status==='rejected').map(r=>r.reason);
  failure=errors.find(e=>e.code!=='TIME_LIMIT')||null;
 }
 clearTimeout(timer);
 const after=ready(configDir,{model,luxembourgish});
 if(failure)throw failure;
 // A short real transcription finds the fastest number of processors for the large Luxembourgish model. It is skipped
 // when little of a time limit is left; the next setup run catches up.
 const left=limit?limit*1000-(Date.now()-began):Infinity,sample=path.join(__dirname,'cloud-check','lb.ogg');
 const speed=after.speech&&after.luxembourgish&&left>45000?await timed('measuring',async()=>require('./local-transcription.cjs').measureThreads(configDir,sample,{timeoutMs:Math.min(90000,left-10000)})):null;
 const report={ready:after.all,companion:VERSION,provider:name,computer:computer(configDir),command,seconds:Math.round((Date.now()-began)/1000),timings,...(speed?.luxembourgish?{luxembourgishProcessors:speed.luxembourgish}:{}),
  speechModels:{general:after.speech?await generalModel(configDir,model):null,luxembourgish:after.luxembourgish},unfinished:after.all?[]:[!after.renderer||!after.speech?'speech tools':null,luxembourgish&&!after.luxembourgish?'Luxembourgish':null].filter(Boolean)};
 saveState(configDir,{provider:name,companion:VERSION,finishedAt:after.all?new Date().toISOString():null,lastSetup:report});
 if(after.all)say(quiet,'\nReady in '+report.seconds+' s. Transcription and clips run on this cloud computer.\nProve it with a real test: '+command+' cloud-check');
 else say(quiet,'\nThe time limit was reached before '+report.unfinished.join(' and ')+' finished. Nothing is lost: run '+command+' cloud-setup to carry on.');
 return report;
}

// --------------------------------------------------------------------------------------------------------- the real test
const SAMPLES={
 en:{title:'English check',text:'Insects were the first animals to take to the air. Their ability to fly helped them evade enemies more easily and find food and mates more efficiently. Pronunciation is relatively easy in Italian since most words are pronounced exactly how they are written. An increasingly more popular option for those planning a gap-year is to travel and learn.'},
 lb:{title:'Lëtzebuergesch Test',text:"Dir kënnt d'Pyramiden an der Däischtert gesinn an Dir kënnt se a Rou gesinn, éier d'Show ufänkt. Eng ëmmer méi beléift Optioun fir déijéineg, déi en Auslandsjoer plangen, ass et ze reesen an ze léieren. Déi meescht Schëlder sinn allerdéngs nëmmen op Katalanesch uginn, well se gesetzlech als éischt Amtssprooch etabléiert ass."}
};
const plain=text=>text.toLocaleLowerCase('lb').normalize('NFC').replace(/[’‘]/g,"'").replace(/d'\s*/g,"d' ").replace(/[^\p{L}\p{N}' ]+/gu,' ').split(/\s+/).filter(Boolean);
/** Share of words that differ (insertions, deletions, changes) between what was said and what was heard. */
function wordErrors(expected,heard){
 const a=plain(expected),b=plain(heard);let row=b.map((_,i)=>i+1);row.unshift(0);
 for(let i=1;i<=a.length;i++){let diagonal=row[0];row[0]=i;for(let j=1;j<=b.length;j++){const up=row[j];row[j]=Math.min(up+1,row[j-1]+1,diagonal+(a[i-1]===b[j-1]?0:1));diagonal=up;}}
 return row[b.length]/a.length;
}
function memoryWatch(){
 const read=()=>{try{const t=fs.readFileSync('/proc/meminfo','utf8'),n=k=>Number(new RegExp('^'+k+':\\s+(\\d+)','m').exec(t)[1])*1024;return n('MemTotal')-n('MemAvailable');}catch{return os.totalmem()-os.freemem();}};
 const start=read();let peak=start;const timer=setInterval(()=>{peak=Math.max(peak,read());},250);timer.unref?.();
 return ()=>{clearInterval(timer);return {peakExtraMB:Math.max(0,Math.round((peak-start)/1e6)),peakTotalMB:Math.round(peak/1e6)};};
}
function command(program,args,options={}){const r=spawnSync(program,args,{encoding:'utf8',maxBuffer:8*1024*1024,timeout:300000,...options});if(r.error||r.status!==0)throw Error(path.basename(program)+' failed: '+(r.error?.message||String(r.stderr||'').trim().slice(-400)));return r;}
function checkVideo(file,format,tools){
 const p=JSON.parse(command(tools.ffprobe,['-v','error','-show_entries','stream=codec_name,codec_type,width,height,pix_fmt:format=duration','-of','json',file]).stdout);
 const v=p.streams.find(s=>s.codec_type==='video'),a=p.streams.find(s=>s.codec_type==='audio'),size=format==='9x16'?[1080,1920]:[1920,1080];
 if(!v||!a||v.codec_name!=='h264'||a.codec_name!=='aac'||v.pix_fmt!=='yuv420p'||v.width!==size[0]||v.height!==size[1])throw Error('A finished clip has the wrong format: '+path.basename(file));
 const decoded=command(tools.ffmpeg,['-v','error','-i',file,'-f','null','-']);if(decoded.stderr.trim())throw Error('A finished clip does not play cleanly: '+decoded.stderr.trim().slice(0,200));
 return {file:path.basename(file),width:v.width,height:v.height,seconds:+Number(p.format.duration).toFixed(2),bytes:fs.statSync(file).size};
}
// "Everything" includes the sign-in: without it the clips can't reach the Library.
function verdict({ok,account}){return !ok?'Something does not work yet.':account&&!account.ok?'Transcription and clips work on this computer. Only the sign-in is still missing.':'Everything works on this computer.';}
async function check(configDir,flags={},{signIn}={}){
 const quiet=Boolean(flags.json),{doctor}=require('./local-dependencies.cjs'),tools=doctor(configDir);
 if(!tools.renderReady||!tools.deliveryReady||!tools.transcription.installed||!tools.transcription.configured)throw Error('This computer is not ready yet. Run: itsends cloud-setup');
 const lux=speech().status(configDir).installed,asked=flags.language===undefined?(lux?['en','lb']:['en']):String(flags.language).split(',');
 for(const l of asked)if(!SAMPLES[l])throw Error('Choose --language en, lb or en,lb.');
 if(asked.includes('lb')&&!lux)throw Error('Luxembourgish is not installed here. Run: itsends cloud-setup');
 const root=path.join(configDir,'cloud-check'),work=path.join(root,'work');fs.rmSync(work,{recursive:true,force:true});fs.mkdirSync(work,{recursive:true,mode:0o700});
 const lock=require('./job-lock.cjs').tryAcquire(path.join(root,'check.lock'));if(!lock)throw Error('A check is already running on this computer.');
 const results=[],beganAll=Date.now(),freeBefore=freeBytes(root);
 try{for(const language of asked){
  const sample=SAMPLES[language],began=Date.now(),memory=memoryWatch(),video=path.join(work,language+'.mp4');say(quiet,'… '+sample.title+': transcribing and rendering');
  try{
   // A moving picture with the spoken sample, made here so the check tests real decoding, scaling and encoding.
   command(tools.media.ffmpeg,['-hide_banner','-loglevel','error','-nostdin','-y','-f','lavfi','-i','testsrc2=size=1280x720:rate=30','-i',path.join(__dirname,'cloud-check',language+'.ogg'),'-shortest','-c:v','libx264','-preset','veryfast','-pix_fmt','yuv420p','-c:a','aac','-b:a','128k',video]);
   const phases={},at={};
   const output=await require('./video-clips.cjs').importVideo({filePath:video,title:sample.title,speakerName:'itsends',language},{configDir,importDirectory:path.join(work,'imported'),timeZone:'Europe/Luxembourg',outputFolder:()=>path.join(work,'delivery'),
    onProgress:phase=>{const now=Date.now();if(at.phase&&at.phase!==phase)phases[at.phase]=(phases[at.phase]||0)+(now-at.time);if(at.phase!==phase){at.phase=phase;at.time=now;}}});
   if(at.phase)phases[at.phase]=(phases[at.phase]||0)+(Date.now()-at.time);
   if(output.noCandidates)throw Error('No clip could be cut from the sample.');
   const transcript=JSON.parse(fs.readFileSync(output.transcript,'utf8')).words,heard=transcript.map(w=>w.word).join(' '),errors=wordErrors(sample.text,heard);
   if(errors>.35)throw Error('The transcript is too far from what was said ('+Math.round(errors*100)+'% of words differ).');
   if(transcript.some((w,i)=>!(w.end>=w.start)||i&&w.start<transcript[i-1].start))throw Error('Word times are out of order.');
   const manifest=JSON.parse(fs.readFileSync(path.join(output.folderPath,'manifest.json'),'utf8')),clips=[];
   for(const clip of manifest.clips)for(const [format,file] of Object.entries(clip.files)){
    const full=path.join(output.folderPath,file);clips.push(checkVideo(full,format,tools.media));
    if(require('./clip-package.cjs').fileHash(full)!==clip.sha256[format])throw Error('A clip does not match its checksum.');
   }
   const zips=fs.readdirSync(path.join(output.folderPath,'READY TO SEND')).filter(n=>n.endsWith('.zip'));if(!zips.length)throw Error('The delivery has no ZIP.');
   for(const zip of zips)command('unzip',['-tqq',path.join(output.folderPath,'READY TO SEND',zip)]);
   // A still from the middle of a spoken word, so the picture shows the highlighted caption.
   const portrait=manifest.clips[0].files['9x16'],picture=path.join(root,language+'-captions.png'),first=manifest.clips[0],spoken=transcript.filter(w=>w.start>=first.start+1&&w.end<=first.end),middle=spoken[Math.floor(spoken.length/2)];
   command(tools.media.ffmpeg,['-hide_banner','-loglevel','error','-nostdin','-y','-ss',String(middle?(middle.start+middle.end)/2-first.start:4),'-i',path.join(output.folderPath,portrait),'-frames:v','1','-vf','scale=540:-2',picture]);
   results.push({language,ok:true,seconds:Math.round((Date.now()-began)/1000),words:transcript.length,wordErrorPercent:+(errors*100).toFixed(1),heard,clips,zips:zips.length,picture,delivery:output.folderPath,phases:Object.fromEntries(Object.entries(phases).map(([k,v])=>[k,+(v/1000).toFixed(1)])),memory:memory(),ranOn:manifest.processing});
   say(quiet,'✓ '+sample.title+': '+transcript.length+' words, '+clips.length+' captioned videos checked, '+results.at(-1).seconds+' s');
  }catch(error){memory();results.push({language,ok:false,error:error.message});say(quiet,'✗ '+sample.title+': '+error.message);}
 }
 const usedMB=Math.max(0,Math.round((freeBefore-freeBytes(root))/1e6));
 if(!flags.keep)fs.rmSync(work,{recursive:true,force:true});
 const account=signIn?await signIn().catch(error=>({ok:false,error:error.message})):null;
 const report={ok:results.every(r=>r.ok),checkedAt:new Date().toISOString(),companion:VERSION,provider:provider(configDir),computer:computer(configDir),seconds:Math.round((Date.now()-beganAll)/1000),workingDiskMB:usedMB,paidServices:'none',speechModels:state(configDir)?.lastSetup?.speechModels||null,results,account};
 fs.writeFileSync(path.join(root,'report.json'),JSON.stringify(report,null,2)+'\n',{mode:0o600});
 if(account)say(quiet,account.ok?'✓ Signed in as "'+account.connector+'"':'– Not signed in to itsends yet. '+(account.error||''));
 say(quiet,'\n'+verdict(report)+' Report: '+path.join(root,'report.json'));
 return report;
 }finally{lock.release();}
}
module.exports={PROVIDERS,DOMAINS,SAMPLES,active,state,saveState,where,provider,signInHelp,computer,missingPackages,canInstall,explain,blockedAddresses,noRoom,retry,installSelf,writeLauncher,writeInstructions,guide,generalModel,ready,setup,check,verdict,wordErrors};
