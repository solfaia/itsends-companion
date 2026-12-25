'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),{spawn,spawnSync}=require('node:child_process');
const {doctor}=require('./local-dependencies.cjs');
const {tryAcquire}=require('./job-lock.cjs');
const IMPORT_LOCK='.import.lock',IMPORT_DONE='import-finished.json';
function sourceFile(value){if(typeof value!=='string'||!path.isAbsolute(value))throw Error('Choose a local video or provide its absolute file path.');const file=fs.realpathSync(value),stat=fs.statSync(file);if(!stat.isFile()||!stat.size||!['.mp4','.mov','.mkv','.webm','.m4v','.avi'].includes(path.extname(file).toLowerCase()))throw Error('Choose a nonempty MP4, MOV, MKV, WebM, M4V or AVI video.');return {file,stat};}
function save(file,value){fs.writeFileSync(file+'.tmp',JSON.stringify(value,null,2),{mode:0o600});fs.renameSync(file+'.tmp',file);}
function run(command,args){return new Promise((resolve,reject)=>{const child=spawn(command,args,{shell:false,stdio:['ignore','ignore','pipe']});let error='';child.stderr.on('data',s=>{error=(error+s).slice(-1500);});child.once('error',reject);child.once('exit',code=>code===0?resolve():reject(Error('Audio extraction failed: '+error)));});}
async function importVideo(input,{configDir,projectContext,onProgress=()=>{},importDirectory,...options}){
 const {file,stat}=sourceFile(input.filePath),tools=doctor(configDir);if(!tools.renderReady||!tools.deliveryReady||!tools.transcription.installed)throw Error('Run setup-local --with-renderer --with-transcription before clipping.');
 const result=spawnSync(tools.media.ffprobe,['-v','error','-show_entries','stream=codec_type,width,height:format=duration','-of','json',file],{shell:false,encoding:'utf8',maxBuffer:1024*1024,timeout:15000});if(result.status!==0)throw Error('FFprobe could not read this video.');const probe=JSON.parse(result.stdout),duration=Number(probe.format?.duration);if(!probe.streams?.some(s=>s.codec_type==='video')||!probe.streams?.some(s=>s.codec_type==='audio')||!Number.isFinite(duration)||duration<=0)throw Error('A playable video with spoken audio is required.');
 const parent=importDirectory||path.join(configDir,'imported-videos');fs.mkdirSync(parent,{recursive:true,mode:0o700});if(fs.realpathSync(parent)!==parent)throw Error('Import workspace must not be a symlink.');
 // The same video with the same choices carries on where an interrupted run stopped (21 Dec 2026: cloud computers get
 // paused or rebuilt). Finished imports are never reused, so asking again after a finished run still starts fresh.
 const {jobKey,sha256}=await sourceKey(file,input),earlier=unfinishedImport(parent,jobKey);
 if(earlier){
  try{onProgress('importing',.03,'Carrying on where the last run stopped');return await finishImport(earlier.directory,earlier.manifest);}finally{earlier.lock.release();}
 }
 checkSpace(parent,stat.size,duration);
 const takeId=crypto.randomUUID(),directory=path.join(parent,'recording_'+takeId);fs.mkdirSync(directory,{recursive:true,mode:0o700});
 const video='original'+path.extname(file).toLowerCase();onProgress('importing',.01,'Preserving your original video');fs.copyFileSync(file,path.join(directory,video),fs.constants.COPYFILE_FICLONE);if(fs.statSync(file).size!==stat.size||fs.statSync(file).mtimeMs!==stat.mtimeMs)throw Error('Source changed while copying; import again after saving it.');
 onProgress('extracting',.03,'Extracting audio for precise word timestamps');await run(tools.media.ffmpeg,['-hide_banner','-loglevel','error','-nostdin','-i',path.join(directory,video),'-map','0:a:0','-vn',/* sound that starts after the picture keeps its place */'-af','aresample=async=1:first_pts=0','-ar','48000','-ac','1','-c:a','flac',path.join(directory,'speech.flac')]);
 const name=(input.speakerName||'Speaker').trim();if(!name||name.length>80)throw Error('Choose a speaker label of at most 80 characters.');const title=(input.title||path.basename(file,path.extname(file))).trim().slice(0,100);
 const context=input.platformAccountId&&projectContext?await projectContext(input.platformAccountId):null;
 const style={enabled:true,palette:'varied',accent:'#f58a22',captionColor:'#fff4df',wordsPerLine:4,maxClips:4,...input.style,...(input.watermark!==undefined?{watermark:input.watermark}:{}),scheduleDrafts:false};delete style.backgroundImage; // Uploaded style images need a local file; never guess paths.
 const videoInfo=probe.streams.find(s=>s.codec_type==='video');const manifest={schemaVersion:1,takeId,sessionId:null,status:'stopped',durationMs:Math.round(duration*1000),clock:{performanceOrigin:Date.now(),startedPerformanceMs:0},participants:[{id:'speaker',role:'host',name}],tracks:[{id:'camera',kind:'video',offsetMs:0,width:videoInfo.width,height:videoInfo.height},{id:'microphone',kind:'audio',offsetMs:0,language:input.language||'auto'}],exports:[{file:video,bytes:stat.size,trackIds:['camera']},{file:'speech.flac',bytes:fs.statSync(path.join(directory,'speech.flac')).size,trackIds:['microphone']}],feedback:[],delivery:{mode:'video',title,readyForClips:true,projectAccountId:input.platformAccountId||null,style},importedSource:{fileName:path.basename(file),bytes:stat.size,modifiedAt:stat.mtime.toISOString(),jobKey,sha256},speakerLabels:'single-label; no automatic diarization'};
 if(context)save(path.join(directory,'project-context.json'),context);
 // session.json is written last: a folder without it was cut off while importing and is never resumed.
 const lock=tryAcquire(path.join(directory,IMPORT_LOCK));save(path.join(directory,'session.json'),manifest);
 try{return await finishImport(directory,manifest);}finally{lock?.release();}

 async function finishImport(folder,take){
  const output=await require('./recording-clips.cjs').processTake(folder,{configDir,projectContext,onProgress,...options});
  save(path.join(folder,IMPORT_DONE),{finishedAt:new Date().toISOString()});
  return {...output,sourceDirectory:folder,speakerLabels:take.speakerLabels,...(earlier?{resumed:true}:{})};
 }
}
async function sourceKey(file,input){
 const hash=crypto.createHash('sha256');for await(const chunk of fs.createReadStream(file,{highWaterMark:4*1024*1024}))hash.update(chunk);
 const {title,speakerName,platformAccountId,language,style,watermark}=input;
 const sha256=hash.digest('hex');
 return {sha256,jobKey:crypto.createHash('sha256').update(JSON.stringify([sha256,title||null,speakerName||null,platformAccountId||null,language||null,style||null,watermark??null])).digest('hex')};
}
function unfinishedImport(parent,jobKey){
 for(const name of fs.readdirSync(parent).filter(n=>/^recording_[a-f0-9-]{36}$/.test(n))){
  const directory=path.join(parent,name);let manifest;
  try{manifest=JSON.parse(fs.readFileSync(path.join(directory,'session.json'),'utf8'));}catch{continue;}
  if(manifest.importedSource?.jobKey!==jobKey||fs.existsSync(path.join(directory,IMPORT_DONE)))continue;
  const lock=tryAcquire(path.join(directory,IMPORT_LOCK));if(lock)return {directory,manifest,lock}; // locked: another run is on it
 }
 return null;
}
// The import keeps a copy of the original, and the delivery folder keeps another. On a Mac both are clones that take no
// extra space. Better to say so now than to fail halfway through a render.
function checkSpace(folder,bytes,seconds,{platform=process.platform,free}={}){
 if(free===undefined)try{const s=fs.statfsSync(folder);free=s.bavail*s.bsize;}catch{return;}
 const need=(platform==='darwin'?0:2*bytes)+seconds*60000+300e6;
 if(free<need)throw Error('Not enough free space for this video: about '+(need/1e9).toFixed(1)+' GB is needed and '+(free/1e9).toFixed(1)+' GB is free. Delete finished clips you already saved, or use a shorter video.');
}
function createVideoJobs(configDir,options){const root=options.jobsDirectory||path.join(configDir,'video-clip-jobs');fs.mkdirSync(root,{recursive:true,mode:0o700});let queue=Promise.resolve();const live=new Set();
 const file=id=>{if(!/^[a-zA-Z0-9_-]{8,100}$/.test(id||''))throw Error('A stable requestId is required.');return path.join(root,id+'.json');};
 function status(id){const f=file(id);if(!fs.existsSync(f))throw Error('Clip job not found.');const job=JSON.parse(fs.readFileSync(f,'utf8'));if(!live.has(id)&&!['complete','failed','no-candidates'].includes(job.phase)){job.phase='failed';job.message='Companion restarted during this job. Original video and intermediate files are preserved; ask your agent to inspect them before retrying.';save(f,job);}return job;}
 function start(input){const f=file(input.requestId),digest=crypto.createHash('sha256').update(JSON.stringify(input)).digest('hex');if(fs.existsSync(f)){const old=status(input.requestId);if(old.inputHash!==digest)throw Error('Request ID already belongs to different input.');return old;}
  sourceFile(input.filePath);const job={id:input.requestId,title:input.title||path.basename(input.filePath),phase:'queued',progress:0,inputHash:digest,approvalRequired:true,published:false};save(f,job);live.add(input.requestId);
  queue=queue.then(async()=>{try{Object.assign(job,await importVideo(input,{configDir,...options,sync:input.sync?options.sync:undefined,onProgress:(phase,progress,message)=>{Object.assign(job,{phase,progress,message});save(f,job);}}),{phase:'complete',progress:1});if(job.noCandidates)job.phase='no-candidates';}catch(error){Object.assign(job,{phase:'failed',message:error.message});}save(f,job);live.delete(input.requestId);});return job;
 }
 return {start,status};
}
async function chooseVideo(){if(process.platform!=='darwin')throw Error('Use the local file path field on this system.');return new Promise((resolve,reject)=>{const p=spawn('/usr/bin/osascript',['-e','POSIX path of (choose file with prompt "Choose a video for Content Machine to clip")'],{shell:false,stdio:['ignore','pipe','ignore']});let out='';p.stdout.on('data',b=>out+=b);p.once('error',reject);p.once('exit',code=>resolve(code===0?out.trim():null));});}
module.exports={checkSpace,sourceFile,importVideo,createVideoJobs,chooseVideo};
