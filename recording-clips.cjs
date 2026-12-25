'use strict';
// Human-started local queue. No devices, active takes, downloads, approvals or publishing.
const fs=require('fs'),path=require('path'),crypto=require('crypto'),{spawn}=require('child_process');
const {buildPackage,safeFile}=require('./clip-package.cjs'),{doctor}=require('./local-dependencies.cjs');
function read(file){if(fs.statSync(file).size>40*1024*1024)throw Error('JSON file too large.');return JSON.parse(fs.readFileSync(file,'utf8'));}
function write(file,value){fs.writeFileSync(file+'.tmp',JSON.stringify(value,null,2),{mode:0o600});fs.renameSync(file+'.tmp',file);}
// Whole minutes only: enough to see that a long recording is moving, without a line for every sentence.
function transcribing(name,index,people,onProgress){return output=>{const match=[...output.matchAll(/TRANSCRIBE_PROGRESS (\d+) (\d+)/g)].at(-1);if(!match)return;const [,at,total]=match.map(Number);if(total)onProgress('transcribing',.05+.2*(index+Math.min(1,at/total))/people,'Transcribing '+name+(total>=120?': '+Math.floor(at/60)+' of '+Math.ceil(total/60)+' minutes':''));};}
function run(command,args,onLine=()=>{}){return new Promise((resolve,reject)=>{const p=spawn(command,args,{shell:false,stdio:['ignore','pipe','pipe']});let last='';p.stdout.on('data',b=>onLine(String(b).slice(-2000)));p.stderr.on('data',b=>{last=(last+String(b)).slice(-1200);});p.once('error',reject);p.once('exit',code=>code===0?resolve():reject(Error('Local media process failed ('+code+'): '+last.replace(/scm_agent_[0-9a-f]+/g,'[redacted]'))));});}
function savedTake(directory){
 const m=read(path.join(directory,'session.json'));
 if(m.status!=='stopped'||m.delivery?.readyForClips!==true||m.delivery.style?.enabled===false)return null;
 return wholeTake(directory,m);
}
function wholeTake(directory,m){
 if(!/^[a-zA-Z0-9-]{8,80}$/.test(m.takeId||'')||!(path.basename(directory)==='recording_'+m.takeId||path.basename(directory).endsWith(' · recording_'+m.takeId))||!['interview','reaction','demo','video'].includes(m.delivery.mode)||!Array.isArray(m.participants)||!m.participants.some(p=>p.role==='host'))throw Error('Invalid saved take identity/participants.');
 for(const e of m.exports||[]){const f=safeFile(directory,e.file);if(!Number.isSafeInteger(e.bytes)||fs.statSync(f).size!==e.bytes)throw Error('Playable export is incomplete.');}
 if(!m.exports?.length)throw Error('No closed playable exports.');return {...m,participants:heardPeople(m)};
}
const names=list=>list.length>1?list.slice(0,-1).join(', ')+' and '+list.at(-1):list[0];
const filmOf=(m,person,kind)=>(m.tracks||[]).find(t=>t.kind===kind&&(person.role==='host'?t.id===(kind==='video'?'camera':'microphone'):t.participantId===person.id)&&hasFilm(m,t));
const hasFilm=(m,track)=>(m.exports||[]).some(e=>e.trackIds?.length===1&&e.trackIds[0]===track.id);
// A guest whose voice never reached the folder isn't in the clips, as long as another guest was heard. The room leaves them out of a take's
// people since 24 Dec 2026 (heardPeople, record-guard.js); in earlier takes they stopped the clips of everybody else.
function heardPeople(m){
 const people=m.participants,heard=Array.isArray(people)?people.filter(p=>p.role==='host'||filmOf(m,p,'audio')):[];
 return heard.some(p=>p.role!=='host')?heard:people;
}
// Somebody asks for the clips of this take, so its switch for automatic clips doesn't count, and neither does a crash or a power cut that
// ended it, as long as everybody's films are whole. The queue still leaves such a take alone (savedTake).
function askedTake(directory){
 const m=read(path.join(directory,'session.json')),films=m.exports||[],label=p=>p.name||(p.role==='host'?'the host':'your guest');
 if(m.sourceCapture==='reference_only')throw Error('This take was recorded on a phone or tablet: the posts it reacts to are not in it, so no clips can be made of it.');
 if(!['stopped','interrupted'].includes(m.status)||!films.length)throw Error(m.status==='stopped'||m.status==='interrupted'&&(m.tracks||[]).every(t=>t.bytes===0)?'There is no playable film in this recording, so no clips can be made of it.':'This recording is not saved yet. Open it in itsends, press Save take, then ask again.');
 if(!m.delivery||!Array.isArray(m.participants))throw Error('Take is not ready for clips.');
 const people=heardPeople(m),lacks=kind=>people.filter(p=>!filmOf(m,p,kind)&&!(kind==='video'&&m.delivery.mode==='demo')).map(label),unheard=lacks('audio');
 if(m.delivery.voiceOnly)throw Error('This is a voice-only recording, so there are no clips. '+(unheard.length?'There is no sound of '+names(unheard)+' in it, so its transcript can\'t be made here either.':'Open it in itsends and press Save take, then ask again for its transcript.'));
 if(['reaction','demo'].includes(m.delivery.mode)&&!m.tracks.some(t=>t.id==='source_video'&&hasFilm(m,t)))throw Error('The film of the '+(m.delivery.mode==='demo'?'screen':'posts')+' is missing in this recording, so no clips can be made of it.');
 const unseen=lacks('video');
 if(unseen.length||unheard.length){const one=films.find(e=>e.trackIds?.length>1&&!e.trackIds.some(id=>id.startsWith('source_')));
  throw Error([unseen.length?'There is no picture of '+names(unseen)+' in this recording.':'',unheard.length?'There is no sound of '+names(unheard)+' in '+(unseen.length?'it':'this recording')+'.':'',one?'Make the clips of one of its films instead: prepare_video_clips with "'+one.file+'".':''].filter(Boolean).join(' '));}
 // The reaction that was running when the take was cut off: its words are there up to that moment.
 return wholeTake(directory,m.status==='interrupted'&&m.feedback?{...m,feedback:m.feedback.map(f=>f.reason==='interrupted'&&!f.skipped?{...f,skipped:false,reason:'stop'}:f)}:m);
}
/** What the person should know about the clips of this take. */
function missing(m,everybody){
 const gone=everybody.filter(p=>!m.participants.some(q=>q.id===p.id)).map(p=>p.name),notes=[];
 if(gone.length)notes.push('No sound of '+names(gone)+' reached this recording, so the clips are without '+(gone.length>1?'them.':'this guest.'));
 if(['reaction','demo'].includes(m.delivery.mode)&&m.tracks.some(t=>t.id==='source_audio'&&!hasFilm(m,t)))notes.push('The sound of the '+(m.delivery.mode==='demo'?'screen':'posts')+' is missing in this recording: the clips have only the voice.');
 return notes;
}
function words(document,offset,speaker,warnings=[]){if(document.wordTimestamps!==true||!Array.isArray(document.segments))throw Error('Real word-timed transcript JSON required.');const out=[];for(const s of document.segments)for(const w of s.words||[]){if(!Number.isFinite(w.start)||!Number.isFinite(w.end)||w.start<0||w.end<w.start||typeof w.word!=='string')throw Error('Invalid word timestamps.');if(w.end===w.start){warnings.push({speaker,word:w.word,start:w.start+offset,end:w.end+offset,reason:'zero_duration_alignment'});continue;}out.push({word:w.word.trim(),start:w.start+offset,end:w.end+offset,speaker,confidence:w.probability??null,is_filler:false});}return out.filter(w=>w.word);}
// A clip's folder is named after what is said in it, so a person finds it again. Other scripts and repeats get a number.
function clipName(title,i,used=new Set()){
 const words=title.replace(/ß/g,'ss').replace(/[æÆ]/g,'ae').replace(/[øØ]/g,'o').replace(/[łŁ]/g,'l').normalize('NFKD').replace(/[\u0300-\u036f'’]/g,'').toLowerCase().match(/[\p{L}\p{N}]+/gu)||[],number=String(i+1).padStart(2,'0');let name='';
 if(words.every(w=>/^[a-z0-9]+$/.test(w)))for(const word of words){if((name+'-'+word).length>24)break;/* Windows allows about 260 characters for a whole path */name+=(name?'-':'')+word;}
 if(name.length<4)name='moment-'+number;else if(used.has(name))name+='-'+number;
 for(let n=2,first=name;used.has(name);n++)name=first+'-'+n;used.add(name);return name;
}
function suggestClips(all,m){
 const ordered=[...all].sort((a,b)=>a.start-b.start),limits=m.delivery.mode==='reaction'?(m.feedback||[]).filter(f=>f.skipped===false&&f.reason!=='interrupted').map(f=>[f.shownAtMs/1000,f.endedAtMs/1000,f.itemId]):[[0,m.durationMs/1000,m.delivery.mode]];const candidates=[];
 for(const [from,to,sourceId]of limits){const selected=ordered.filter(w=>w.start>=from&&w.end<=to);let start=0;
  while(start<selected.length){let end=start;while(end+1<selected.length&&selected[end+1].end-selected[start].start<70){if(selected[end].end-selected[start].start>=20&&(/[.!?]$/.test(selected[end].word)||selected[end+1].start-selected[end].end>1.2))break;end++;}
   const ws=selected.slice(start,end+1),duration=ws.at(-1).end-ws[0].start,text=ws.map(w=>w.word).join(' ');if(duration>=15&&duration<=90&&ws.length>=25){const score=(text.match(/\b(because|but|instead|problem|learn|build|change|important|why|how|million|model|AI)\b/gi)||[]).length;candidates.push({start:ws[0].start,end:ws.at(-1).end,words:ws,transcript:text,speakers:[...new Set(ws.map(w=>w.speaker))],sourceId,score});}start=end+1;
  }
 }
 const max=Math.max(1,Math.min(8,Number(m.delivery.style?.maxClips)||4));const picked=[];for(const c of candidates.sort((a,b)=>b.score-a.score||a.start-b.start)){if(picked.some(p=>Math.max(p.start,c.start)<Math.min(p.end,c.end)))continue;picked.push(c);if(picked.length>=max)break;}const names=new Set();return picked.map((c,i)=>{const title=c.transcript.split(/(?<=[.!?])\s/)[0].slice(0,100),slug=clipName(title,i,names);return {...c,slug,title,answerGroup:c.sourceId||'interview',story:c.sourceId+'-'+slug,reason:'Automatic sentence-bounded draft; review meaning, context and transcript before posting.',priority:max-i,captions:{instagram:title+'\n\n'+c.transcript.slice(0,1700),x:title.slice(0,130),linkedin:title+'\n\n'+c.transcript.slice(0,2400)},style:{...m.delivery.style,variant:i%4},selection:'automatic-draft'};});
}
async function processTake(directory,{configDir,timeZone,onProgress=()=>{},sync,recording,outputFolder,projectContext,language,voiceApi,workspace,asked=false}){
 // Round 21: a Voice only take has no picture: its voices are transcribed on this computer, no clips are cut.
 if(require('./voice-only-takes.cjs').voiceTake(directory))return require('./voice-only-takes.cjs').processVoiceTake(directory,{configDir,language,onProgress,voiceApi});
 // The episode's spoken language wins over the browser's track language (17 Nov 2026: a Luxembourgish take was saved as en/auto).
 if(language!==undefined&&!/^[a-z]{2,3}$/.test(language))throw Error('language must be a short code such as lb, en or de.');
 const m=asked?askedTake(directory):savedTake(directory);if(!m)throw Error('Take is not ready for clips.');const everybody=read(path.join(directory,'session.json')).participants,warnings=missing(m,everybody);
 // Snapshot before transcription/rendering: a later settings change affects only later jobs.
 const outputRoot=outputFolder?outputFolder(path.dirname(directory)):path.join(path.dirname(directory),'Studio Clips');if(recording)await recording(m.sessionId);
 const root=path.join(directory,'clip-work');fs.mkdirSync(root,{recursive:true,mode:0o700});if(fs.realpathSync(root)!==root)throw Error('Clip workspace must not be a symlink.');const tools=doctor(configDir);if(!tools.renderReady||!tools.deliveryReady||!tools.transcription.installed)throw Error('Run setup-local --with-renderer --with-transcription first.');const local=path.join(configDir,'local-transcription'),settings=read(path.join(local,'settings.json')),python=path.join(local,'venv',process.platform==='win32'?'Scripts':'bin',process.platform==='win32'?'python.exe':'python');
 let brandContext=null;if(m.delivery.projectAccountId&&projectContext){brandContext=await projectContext(m.delivery.projectAccountId);write(path.join(root,'project-context.json'),brandContext);}
 const sources=[],all=[],timingWarnings=[];for(const person of m.participants){if(!person.id||!person.name)throw Error('Chosen participant name missing.');const track=m.tracks.find(t=>t.kind==='audio'&&(person.role==='host'?t.id==='microphone':t.participantId===person.id));if(!track)throw Error('Speaker audio missing: '+person.name);const exported=m.exports.find(e=>e.trackIds.length===1&&e.trackIds[0]===track.id);if(!exported)throw Error('Separate speaker audio export missing.');const transcript=path.join(root,track.id+'.transcript.json');onProgress('transcribing',.05+.2*sources.length/m.participants.length,'Transcribing '+person.name);
  if(!fs.existsSync(transcript))await run(python,[path.join(__dirname,'local-transcription.py'),'--model',settings.model,'--cache',path.join(local,'models'),'--file',safeFile(directory,exported.file),'--output',transcript,'--speaker',person.id,'--language',language||(/^[a-z]{2}$/.test(track.language)?track.language:'auto'),'--threads',String(settings.threads),...require('./speech-models.cjs').pythonArgs(configDir)],transcribing(person.name,sources.length,m.participants.length,onProgress));
  const doc=read(transcript),timed=words(doc,(track.offsetMs||0)/1000,person.id,timingWarnings);all.push(...timed);sources.push({file:transcript});
 }
 // A take that was cut off in its first seconds can lack its length: then it is as long as what was said.
 if(asked&&!(m.durationMs>0)&&all.length)m.durationMs=Math.ceil(Math.max(...all.map(w=>w.end))*1000);
 all.sort((a,b)=>a.start-b.start);const combined=path.join(root,'word-transcript.json');write(combined,{schemaVersion:1,wordTimestamps:true,timebase:'recording-seconds',recordingId:m.takeId,participants:m.participants,words:all,timingWarnings,fillerCutting:false});sources.push({file:combined});
 const reviewFile=path.join(root,'reviewed-recipe.json');let recipe;if(fs.existsSync(reviewFile)){recipe=read(reviewFile);if(recipe.recordingId!==m.takeId||recipe.mode!==m.delivery.mode)throw Error('Reviewed recipe belongs to a different take.');for(const c of recipe.clips)c.words=all.filter(w=>w.start>=c.start&&w.end<=c.end);}else{const clips=suggestClips(all,m);if(!clips.length)return {noCandidates:true,message:'No sentence-bounded 15–90 second draft found. Transcript is saved; an agent can prepare a reviewed recipe.'};recipe={schemaVersion:1,recordingId:m.takeId,mode:m.delivery.mode,title:m.delivery.title,date:new Intl.DateTimeFormat('en-CA',{timeZone,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(m.clock.performanceOrigin+m.clock.startedPerformanceMs)),timeZone,participants:m.participants,clips};}
 if(JSON.stringify(recipe.participants)===JSON.stringify(everybody))recipe.participants=m.participants;
 if(JSON.stringify(recipe.participants)!==JSON.stringify(m.participants)||!Array.isArray(recipe.clips)||recipe.clips.length>8)throw Error('Use the saved participants and at most eight clips.');
 for(const c of recipe.clips){if(!c.words?.length)throw Error('Clip lacks timed words.');if(!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(c.slug)||!Number.isFinite(c.start)||!Number.isFinite(c.end)||c.start<0||c.end>m.durationMs/1000||c.end<=c.start||c.end-c.start>140)throw Error('Invalid clip slug or source interval.');}
 for(let i=0;i<recipe.clips.length;i++)for(let j=i+1;j<recipe.clips.length;j++)if(Math.max(recipe.clips[i].start,recipe.clips[j].start)<Math.min(recipe.clips[i].end,recipe.clips[j].end))throw Error('Reviewed clips overlap; trim source intervals before rendering.');
 if(brandContext?.status==='linked')recipe.projectContextRef={id:brandContext.project.id,name:brandContext.project.profile.name,revision:brandContext.project.revision,source:'available_for_review',correctionIds:brandContext.memory.filter(e=>e.kind==='correction').map(e=>e.id)};
 // Two workspaces on one computer share the itsends folder: the clips say whose they are (a code, never a name).
 if(workspace)recipe.workspace=workspace;recipe.processing=require('./cloud.cjs').where(configDir);recipe.sources=[...sources,...m.exports.map(e=>({file:safeFile(directory,e.file)})),{file:path.join(directory,'session.json')}];recipe.render={recording:directory,manifest:m,ffmpeg:tools.media.ffmpeg,font:tools.captionFont,backgroundImage:m.delivery.style?.backgroundImage?safeFile(directory,'clip-background.image'):null,watermark:require('./watermark.cjs').watermarkPlan(m.delivery.style?.watermark)};const renderRecipe=path.join(root,'render-recipe.json');write(renderRecipe,recipe);
 onProgress('rendering',.3,'Rendering portrait and landscape clip drafts');await run(python,[path.join(__dirname,'clip-render.py'),renderRecipe,root],line=>{const match=line.match(/CLIP_PROGRESS (\d+)\/(\d+)/);if(match)onProgress('rendering',.3+.45*Number(match[1])/Number(match[2]),'Rendering clip formats '+match[1]+'/'+match[2]);});
 recipe=read(renderRecipe);recipe.revision=crypto.createHash('sha256').update(JSON.stringify(recipe.clips.map(({files,wordsFile,...clip})=>clip))).digest('hex').slice(0,12);recipe.work=fs.readdirSync(root).filter(n=>/\.(json|ass|png|srt)$/.test(n)).map(n=>path.join(root,n));const clipTitle=recipe.title.replace(/[^\p{L}\p{N} .-]/gu,'').slice(0,100),ids=m.takeId.slice(0,8)+' '+recipe.revision.slice(0,8),earlier=path.join(outputRoot,recipe.date+' '+clipTitle+' '+ids);/* Named like recordings and films (docs/FILE_ORGANIZATION.md). A package made before 0.88.0 keeps its folder. */const folder=fs.existsSync(earlier)?earlier:path.join(outputRoot,recipe.date+' · '+clipTitle+' · '+ids);onProgress('organizing',.8,'Organizing speaker folders, captions and ZIPs');commitDelivery(recipe,folder);
 if(sync)onProgress('uploading',.9,'Adding organized clip drafts to Clips');if(sync)await sync(folder,m.delivery.style||{});return {folderPath:folder,clips:recipe.clips.length,transcript:combined,...(warnings.length?{warnings}:{})};
}
function commitDelivery(recipe,folder){
 const parent=path.dirname(folder);fs.mkdirSync(parent,{recursive:true,mode:0o700});if(fs.realpathSync(parent)!==parent)throw Error('Delivery parent must not be a symlink.');
 if(fs.existsSync(folder)){if(read(path.join(folder,'manifest.json')).recordingId!==recipe.recordingId)throw Error('Delivery folder belongs to another recording.');return;}
 const staging=folder+'.building',marker=path.join(staging,'.companion-build.json');
 if(fs.existsSync(staging)){if(fs.realpathSync(staging)!==staging||read(marker).recordingId!==recipe.recordingId)throw Error('Unrecognized staging folder; preserve it for review.');fs.rmSync(staging,{recursive:true});}
 fs.mkdirSync(staging,{mode:0o700});write(marker,{recordingId:recipe.recordingId});buildPackage(recipe,staging);fs.unlinkSync(marker);fs.renameSync(staging,folder);
}
async function watchRecordings(directory,{configDir,timeZone,once=false,includeExisting=false,retry=false,...options}){
 directory=fs.realpathSync(directory);const control=path.join(directory,'.clip-companion');fs.mkdirSync(control,{recursive:true,mode:0o700});if(fs.realpathSync(control)!==control)throw Error('Queue directory must not be a symlink.');const indexFile=path.join(control,'queue.json'),lockFile=path.join(control,'watch.lock');let lock;try{lock=fs.openSync(lockFile,'wx',0o600);fs.writeSync(lock,String(process.pid));}catch{throw Error('Watcher already running or interrupted. Check .clip-companion/watch.lock before restarting.');}
 // The itsends folder holds its recordings in Meetings, Demos and Reactions; any other folder holds them directly.
 const {rootOf,RECORDINGS}=require('./visible-folder.cjs'),places=()=>['',...(rootOf(directory)===directory?RECORDINGS.filter(n=>{try{return fs.lstatSync(path.join(directory,n)).isDirectory();}catch{return false;}}):[])];
 const names=()=>places().flatMap(place=>fs.readdirSync(path.join(directory,place),{withFileTypes:true}).filter(e=>e.isDirectory()&&/(?:^| · )recording_[a-zA-Z0-9-]+$/.test(e.name)).map(e=>path.join(place,e.name)));
 const state=fs.existsSync(indexFile)?read(indexFile):{schemaVersion:1,ignored:includeExisting?[]:names().filter(n=>{try{return !!savedTake(path.join(directory,n));}catch{return true;}}),jobs:{}};if(includeExisting)state.ignored=[];const attempted=new Set();
 const snapshot=()=>({folderName:path.basename(directory),jobs:Object.values(state.jobs).map(({id,title,phase,progress,message,folderPath,clips})=>({id,title,phase,progress,message,folderPath,clips}))});let closing=false;const close=()=>{closing=true;};process.once('SIGINT',close);process.once('SIGTERM',close);
 try{await options.onReady?.(snapshot);write(indexFile,state);do{for(const name of names()){if(closing)break;if(state.ignored.includes(name)||attempted.has(name))continue;const old=state.jobs[name];if(old?.phase==='complete'||old?.phase==='no-candidates'||old?.phase==='failed'&&!retry)continue;let m;try{m=savedTake(path.join(directory,name))||require('./voice-only-takes.cjs').voiceTake(path.join(directory,name));}catch{continue;}if(!m)continue;attempted.add(name);const job=state.jobs[name]={id:name,title:m.delivery.title,phase:'queued',progress:0,message:m.delivery.voiceOnly?'Queued: transcribing the voices on this computer':'Queued for local processing'};write(indexFile,state);
   try{const result=await processTake(path.join(directory,name),{configDir,timeZone,...options,onProgress:(phase,progress,message)=>{Object.assign(job,{phase,progress,message});write(indexFile,state);options.onProgress?.(snapshot());}});Object.assign(job,result,{phase:result.noCandidates?'no-candidates':'complete',progress:1,message:result.message||'Clips ready · say “Post my new clips” to your AI'});if(result.voiceOnly)job.folderPath=result.transcriptFolder;}catch(error){Object.assign(job,{phase:'failed',message:error.message.slice(0,1600)});}write(indexFile,state);options.onProgress?.(snapshot());}
  if(!once&&!closing)await new Promise(resolve=>setTimeout(resolve,3000));}while(!once&&!closing);}finally{process.removeListener('SIGINT',close);process.removeListener('SIGTERM',close);fs.closeSync(lock);fs.unlinkSync(lockFile);options.onClose?.();}
 return snapshot();
}
module.exports={transcribing,savedTake,askedTake,words,suggestClips,clipName,processTake,watchRecordings,commitDelivery};
