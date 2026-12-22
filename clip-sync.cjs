'use strict';
// Private assets and approval-required Calendar drafts; no publishing or approval call.
const fs=require('fs'),path=require('path'),crypto=require('crypto');
const {safeFile,fileHash,localISO}=require('./clip-package.cjs');
const parseTweet=require('./vendor/x-caption.cjs');
const hash=v=>crypto.createHash('sha256').update(v).digest('hex');
const dateIn=(n,z)=>new Intl.DateTimeFormat('en-CA',{timeZone:z,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(n));
const nextDay=d=>new Date(Date.parse(d+'T12:00:00Z')+86400000).toISOString().slice(0,10);
function nextSlots(entries,{timeZone,accounts,slots,slotsPerDay=1,existing=[],now=Date.now()}){
 new Intl.DateTimeFormat('en',{timeZone});if(!Number.isInteger(slotsPerDay)||slotsPerDay<1||slotsPerDay>3)throw Error('slotsPerDay must be 1–3.');
 const occupied=new Set(existing.filter(r=>!['cancelled','rejected','archived'].includes(r.status)).map(r=>r.platform_account_id+'|'+new Date(r.scheduled_for).toISOString())),guestDays=new Set(),answerDays=new Map(),counts=new Map();const result=[];
 for(const c of entries){let date=dateIn(now,timeZone),found=false;for(let d=0;d<365&&!found;d++,date=nextDay(date)){
  if((counts.get(date)||0)>=slotsPerDay||(c.guestSpeakers||[]).some(g=>guestDays.has(date+'|'+g))||answerDays.has(c.answerGroup)&&Date.parse(date)-Date.parse(answerDays.get(c.answerGroup))<3*86400000)continue;
  const targets=[];for(const [platform,account]of Object.entries(accounts||{})){if(!account)continue;const times=slots?.[platform];if(!Array.isArray(times)||!times.length||times.length>12)throw Error('Configure posting slots for '+platform);let chosen;for(const time of [...times].sort()){let instant;try{instant=localISO(date,time,timeZone);}catch(error){if(error.message.includes('DST'))continue;throw error;}if(Date.parse(instant)>now+60000&&!occupied.has(account+'|'+instant)){chosen=instant;break;}}
   if(!chosen){targets.length=0;break;}const t=c.targets.find(t=>t.platform===platform);if(!t)throw Error('Unsupported posting platform.');targets.push({...t,platformAccountId:account,scheduledFor:chosen});}
  if(!targets.length)continue;for(const t of targets)occupied.add(t.platformAccountId+'|'+t.scheduledFor);counts.set(date,(counts.get(date)||0)+1);for(const g of c.guestSpeakers||[])guestDays.add(date+'|'+g);answerDays.set(c.answerGroup,date);result.push({...c,targets});found=true;
 }if(!found)throw Error('No free configured posting slots in the next year.');}return result;
}
async function syncPackage(folderPath,options,api){
 const root=fs.realpathSync(folderPath),manifest=JSON.parse(fs.readFileSync(safeFile(root,'manifest.json'),'utf8')),plan=JSON.parse(fs.readFileSync(safeFile(root,'posting-plan.json'),'utf8'));
 if(manifest.schemaVersion!==1||plan.schemaVersion!==1||manifest.packageId!==plan.packageId||plan.approvalRequired!==true)throw Error('Invalid delivery package.');
 for(const c of [...manifest.clips,...plan.entries.map(e=>({captions:Object.fromEntries(e.targets.map(t=>[t.platform,t.caption]))}))])for(const [platform,caption]of Object.entries(c.captions||{})){if(typeof caption!=='string'||!caption.trim()||platform==='x'&&(!parseTweet(caption).valid||parseTweet(caption).weightedLength>280)||platform==='instagram'&&caption.length>2200||platform==='linkedin'&&caption.length>3000)throw Error('Invalid platform caption.');}
 const files=[];for(const c of manifest.clips){for(const [format,relative]of Object.entries(c.files)){const file=safeFile(root,relative);if(!['9x16','16x9'].includes(format)||fileHash(file)!==c.sha256[format])throw Error('Clip format/hash mismatch.');const probe=options.probe(file);if(probe.probeError||!probe.durationSeconds||!probe.width||Math.abs(probe.width/probe.height-(format==='9x16'?9/16:16/9))>.025)throw Error('Clip media failed validation.');files.push({c,format,relative,file});}}
 let entries=[];if(options.scheduleDrafts){if(!Object.values(options.accounts||{}).some(Boolean))throw Error('Choose exact posting accounts before speedy scheduling.');for(const [platform,id]of Object.entries(options.accounts)){if(!id)continue;if(!['instagram','x','linkedin'].includes(platform)||!options.connections.some(c=>c.id===id&&c.platform===platform&&c.status==='connected'))throw Error('Posting account unavailable: '+platform);}
  // Fully read the occupied Calendar window before selecting any slot.
  const existing=[];let cursor;const cursors=new Set();do{const page=await api.calendar({from:new Date(options.now||Date.now()).toISOString(),to:new Date((options.now||Date.now())+366*86400000).toISOString(),limit:200,...(cursor?{cursor}:{})});if(!Array.isArray(page.schedule))throw Error('Calendar coverage could not be verified.');existing.push(...page.schedule);cursor=page.page?.nextCursor;if(page.page?.truncated&&!cursor||cursor&&cursors.has(cursor))throw Error('Calendar pagination incomplete.');if(cursor)cursors.add(cursor);if(existing.length>20000)throw Error('Calendar too large to verify free slots.');}while(cursor);
  entries=nextSlots(plan.entries,{...options,existing});
 }
 const identity=hash(JSON.stringify({origin:options.apiOrigin,tenant:options.tenantId,package:manifest.packageId})),receiptFile=path.join(root,'WORK','clips-sync.json'),lockFile=path.join(root,'WORK','clips-sync.lock');let lock;
 // A lock left by an interrupted computer is taken over (job-lock.cjs); a running sync keeps it.
 lock=require('./job-lock.cjs').tryAcquire(lockFile);if(!lock)throw Error('Clip sync already running; wait for it to finish.');
 try{let receipt=fs.existsSync(receiptFile)?JSON.parse(fs.readFileSync(receiptFile,'utf8')):{identity,assets:{},drafts:{},pendingUpload:null};if(receipt.identity!==identity)throw Error('Receipt belongs to a different tenant/API.');if(receipt.pendingUpload)await settleUpload(receipt,files,manifest,api);
  const priorFile=path.join(root,'WORK','import-receipt.json');let prior=null;if(fs.existsSync(priorFile)){prior=JSON.parse(fs.readFileSync(priorFile,'utf8'));if(prior.identity!==identity||prior.pendingUpload)throw Error('Previous import identity or upload outcome requires reconciliation.');}
  receipt.enriched=receipt.enriched||{};
  const save=()=>{fs.writeFileSync(receiptFile+'.tmp',JSON.stringify(receipt,null,2),{mode:0o600});fs.renameSync(receiptFile+'.tmp',receiptFile);};
  for(const {c,format,relative,file}of files){const metadata={clipPackageId:manifest.packageId,clipId:c.id,clipNumber:c.number,format,recordingId:manifest.recordingId,recordingTitle:manifest.title,mode:manifest.mode,projectContext:manifest.projectContext||null,speakers:manifest.participants.filter(p=>c.speakers.includes(p.id)).map(p=>({id:p.id,name:p.name||p.firstName})),captions:c.captions,transcript:c.transcript,sourceStart:c.start,sourceEnd:c.end,style:c.style||{},sha256:c.sha256[format],draft:true};
   const previous=prior?.assets?.[hash(relative+'|'+c.sha256[format])];if(previous&&!receipt.assets[relative]){receipt.assets[relative]=previous;save();}
   if(receipt.assets[relative]){if(previous&&!receipt.enriched[relative]){if(!api.update)throw Error('Existing clip metadata update unavailable.');await api.update(receipt.assets[relative],metadata);receipt.enriched[relative]=true;save();}continue;}
   receipt.pendingUpload=relative;save();const uploaded=await api.upload({filePath:file,kind:'video',role:'final',contentType:'video/mp4',title:c.number+' '+c.title,metadata:{...metadata,...(manifest.processing?{processing:manifest.processing}:{})}});const id=uploaded.asset?.id||uploaded.id;if(!id)throw Error('Upload identity missing; reconcile before retrying.');receipt.assets[relative]=id;receipt.pendingUpload=null;save();}
  if(options.scheduleDrafts){if(prior&&Object.keys(prior.drafts||{}).length)throw Error('This package already has reviewed Calendar drafts; edit those instead of scheduling duplicates.');const settings=hash(JSON.stringify({accounts:options.accounts,slots:options.slots,slotsPerDay:options.slotsPerDay||1,timeZone:options.timeZone}));if(receipt.scheduleSettings&&receipt.scheduleSettings!==settings)throw Error('Scheduling settings changed; edit existing Calendar drafts.');receipt.scheduleSettings=settings;if(receipt.plan)entries=receipt.plan;else{receipt.plan=entries;save();}for(const c of entries)for(const t of c.targets){const assetId=receipt.assets[t.file];if(!assetId)throw Error('Scheduled file not synced.');const key='clips-'+hash(identity+'|'+c.id+'|'+t.platformAccountId+'|'+t.platform).slice(0,56);if(receipt.drafts[key])continue;receipt.drafts[key]=await api.draft({idempotencyKey:key,platform:t.platform,platformAccountId:t.platformAccountId,scheduledFor:t.scheduledFor,assetId,caption:t.caption,...(t.platform==='instagram'?{trial:{enabled:t.trial.enabled,strategy:'MANUAL'},placement:'reel',shareToFeed:true}:{})});save();}}
  return {packageId:manifest.packageId,assets:receipt.assets,drafts:receipt.drafts,published:false,approvalRequired:true};
 }finally{lock.release();}
}
// An upload was interrupted (21 Dec 2026: cloud computers get paused). Ask the Library whether that exact file arrived:
// if so, keep it; if the Library was read to its end without it, send it again. Never guess when it can't be checked.
async function settleUpload(receipt,files,manifest,api){
 const pending=files.find(f=>f.relative===receipt.pendingUpload),stuck=()=>Error('Uncertain upload; reconcile '+receipt.pendingUpload+' before resending.');
 if(!pending||!api.clips)throw stuck();
 let cursor=null;
 for(let page=0;page<20;page++){
  const result=await api.clips(cursor);if(!Array.isArray(result?.assets))throw stuck();
  const found=result.assets.find(a=>{const m=a.metadata||a.metadata_json||{};return m.clipPackageId===manifest.packageId&&m.clipId===pending.c.id&&m.format===pending.format&&m.sha256===pending.c.sha256[pending.format];});
  if(found){receipt.assets[pending.relative]=found.id;receipt.pendingUpload=null;return;}
  cursor=result.nextCursor;if(!cursor){receipt.pendingUpload=null;return;}
 }
 throw stuck();
}
module.exports={syncPackage,nextSlots};
