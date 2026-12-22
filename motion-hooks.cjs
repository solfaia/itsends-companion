'use strict';
const fs=require('fs'),path=require('path'),crypto=require('crypto'),catalog=require('./motion-hooks.json');
const digest=v=>crypto.createHash('sha256').update(JSON.stringify(v)).digest('hex');
function preference(value){
 const h=value||{mode:'rotation'},m=h.mode;
 if(!h||typeof h!=='object'||Array.isArray(h)||!['rotation','fixed','custom','none'].includes(m)||Object.keys(h).some(k=>!['mode','name','libraryItemId','file','visual','gain','label'].includes(k)))throw Error('Invalid hook preference');
 if(m==='fixed'&&(!Object.hasOwn(catalog,h.name)||h.name.startsWith('_')||Object.keys(h).some(k=>!['mode','name'].includes(k)))||['rotation','none'].includes(m)&&Object.keys(h).some(k=>k!=='mode'))throw Error('Choose a listed hook');
 if(m==='custom'){
  if(h.file){if(typeof h.file!=='string'||h.libraryItemId||h.name||h.visual&&!['punch','whip','glow','shake','glitch','pulse','freeze','dim','none'].includes(h.visual)||h.gain!==undefined&&(!Number.isFinite(h.gain)||h.gain<0||h.gain>1.2)||h.label!==undefined&&(typeof h.label!=='string'||h.label.length>100))throw Error('Invalid local custom hook');}
  else if(!/^[A-Za-z0-9_-]{1,100}$/.test(h.libraryItemId||'')||Object.keys(h).some(k=>!['mode','libraryItemId'].includes(k)))throw Error('Choose an owned sound item');
 }
 return {...h};
}
function list(saved){return {house:catalog._house, hooks:Object.entries(catalog).filter(([id])=>!id.startsWith('_')).map(([id,value])=>({id,...value,moods:catalog._moods[id]||[],house:catalog._house.includes(id)})),preference:preference(saved),askOnce:!saved,options:['rotation','fixed','custom','none'],defaults:'Twelve approved mood-matched hooks; no repeat until the cycle is exhausted. Custom WAV/MP3, visual and gain are saved in this project Library.'};}
function choose(spec,rows,saved){const pref=preference(saved),old=rows.find(r=>r.filmId===require('./motion-series.cjs').identity(spec));if(old?.hookSelection)return old.hookSelection;
 if(Object.hasOwn(spec,'hook'))return {mode:'override',hook:spec.hook};
 if(pref.mode==='none')return {mode:'none',hook:'none'};
 if(pref.mode==='fixed')return {mode:'fixed',hook:pref.name};
 if(pref.mode==='custom')return pref.file?{mode:'override',hook:Object.fromEntries(Object.entries(pref).filter(([k])=>k!=='mode'))}:{mode:'custom',libraryItemId:pref.libraryItemId};
 const used=rows.filter(r=>r.hookSelection?.mode==='rotation').map(r=>r.hookSelection.hook),cycle=used.length%catalog._house.length,free=catalog._house.filter(h=>!used.slice(used.length-cycle).includes(h)),text=((spec.cues||[]).slice(0,2).map(c=>c.text||'').join(' ')+' '+(spec.feature?.name||'')).toLowerCase();
 const score=h=>(catalog._moods[h]||[]).filter(w=>text.includes(w)).length;free.sort((a,b)=>score(b)-score(a)||catalog._house.indexOf(a)-catalog._house.indexOf(b));return {mode:'rotation',hook:free[0],moodScore:score(free[0]),cycle:Math.floor(used.length/catalog._house.length)};
}
async function materialize(config,root,libraryItemId,deps,projectId){
 const out=await deps.request('GET','/api/connector/creative-library/'+encodeURIComponent(libraryItemId));if(out.record?.projectId!==projectId||out.record.kind!=='sound')throw Error('Hook sound is not in this exact project');const destination=path.join(root,'hooks',libraryItemId+'-'+out.record.revision+'.wav');if(fs.existsSync(destination))return {file:destination,record:out.record};if(fs.existsSync(destination.replace(/\.wav$/,'.mp3')))return {file:destination.replace(/\.wav$/,'.mp3'),record:out.record};const file=(out.files||[]).find(f=>!f.unavailable&&['audio/wav','audio/mpeg','audio/mp3','audio/x-wav'].includes(f.contentType));if(!file||file.sizeBytes>5000000)throw Error('Hook sound missing or too large');const url=new URL(file.previewUrl||file.preview_url||file.downloadUrl||file.download_url||'');if(url.origin!==new URL(config.apiUrl).origin||url.protocol!=='https:'||url.username||url.password)throw Error('Hook download must use the authenticated API media origin');
 const response=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(15000)});if(!response.ok)throw Error('Hook source unavailable; refresh the Library');const reader=response.body.getReader(),chunks=[];let size=0;for(;;){const part=await reader.read();if(part.done)break;size+=part.value.length;if(size>5000000){await reader.cancel();throw Error('Hook exceeds 5 MB');}chunks.push(Buffer.from(part.value));}fs.mkdirSync(path.dirname(destination),{recursive:true,mode:0o700});const suffix=file.contentType.includes('mp')?'.mp3':'.wav',target=destination.replace(/\.wav$/,suffix);fs.writeFileSync(target,Buffer.concat(chunks),{mode:0o600});return {file:target,record:out.record};
}
module.exports={list,choose,preference,materialize,digest};
async function save(root,project,input,job,deps){
 if(input.confirm!==true||!Number.isInteger(input.expectedProjectRevision)||typeof input.idempotencyKey!=='string'||input.idempotencyKey.length<8||input.idempotencyKey.length>128)throw Error('Approve this exact hook preference; use confirm, idempotencyKey and the current project revision');
 const selected=preference(input.preference);if(selected.file)throw Error('MCP hook preferences use owned Library IDs; audition custom files first');const receiptPath=path.join(root,'hook-saves',digest(input.idempotencyKey)+'.json'),fingerprint=digest({preference:selected,jobId:input.jobId,hookIndex:input.hookIndex});let receipt;
 if(fs.existsSync(receiptPath)){receipt=JSON.parse(fs.readFileSync(receiptPath));if(receipt.fingerprint!==fingerprint)throw Error('Hook idempotency key conflicts with a different choice');if(receipt.result)return {...receipt.result,replayed:true};}else receipt={fingerprint};
 const persist=()=>{fs.mkdirSync(path.dirname(receiptPath),{recursive:true,mode:0o700});const tmp=receiptPath+'.tmp';fs.writeFileSync(tmp,JSON.stringify(receipt),{mode:0o600});fs.renameSync(tmp,receiptPath);};
 let chosen={...selected};
 if(project.revision!==input.expectedProjectRevision&&!receipt.library&&JSON.stringify(project.profile?.motion?.hookPreference)!==JSON.stringify(selected))throw Error('Project changed; read and merge its current profile revision');
 if(selected.mode==='custom'&&!selected.libraryItemId){throw Error('Select the auditioned custom sound using a custom preference and hookIndex');}
 if(selected.mode==='custom'&&selected.libraryItemId==='audition'){
  const option=job?.result?.hooks?.find(h=>h.index===input.hookIndex);if(job?.command!=='audition_hooks'||job.status!=='completed'||!option?.file||!option.custom)throw Error('Complete and review this exact custom hook audition first');
  const file=fs.realpathSync(option.file);if(!file.startsWith(fs.realpathSync(job.output)+path.sep))throw Error('Hook file is outside this owned job');
  if(!receipt.asset){const uploaded=await deps.upload({filePath:file,title:option.name,contentType:'audio/wav',metadata:{projectId:project.id,motionHook:true}});receipt.asset=uploaded.asset?.id||uploaded.id;if(!receipt.asset)throw Error('Hook upload returned no asset ID');persist();}
  if(!receipt.library){const result=await deps.request('POST','/api/connector/creative-library',{idempotencyKey:input.idempotencyKey+'-library',data:{projectId:project.id,kind:'sound',name:option.name,description:'Approved attention hook',assetIds:[receipt.asset],tags:['attention-hook'],motion:{schemaVersion:1,hook:{visual:option.visual,gain:option.gain}},usageNotes:'Custom hook selected from the real-opening audition. Reuse only in this project.'}});receipt.library=result.record?.id;if(!receipt.library)throw Error('Hook Library save returned no ID');persist();}
  chosen={mode:'custom',libraryItemId:receipt.library};const cached=path.join(root,'hooks',receipt.library+'.wav');fs.mkdirSync(path.dirname(cached),{recursive:true,mode:0o700});fs.copyFileSync(file,cached);fs.chmodSync(cached,0o600);
 }
 if(JSON.stringify(project.profile?.motion?.hookPreference)===JSON.stringify(chosen)){receipt.result={saved:true,preference:chosen,projectRevision:project.revision,libraryItemId:chosen.libraryItemId||null};persist();return receipt.result;}
 if(project.revision!==input.expectedProjectRevision)throw Error('Project changed; read and merge its current profile revision');
 const out=await deps.request('PUT','/api/connector/content-projects/'+encodeURIComponent(project.id),{expectedRevision:project.revision,profile:{...project.profile,motion:{schemaVersion:1,hookPreference:chosen}}});receipt.result={saved:true,preference:chosen,projectRevision:out.project?.revision,libraryItemId:receipt.library||chosen.libraryItemId||null};persist();return receipt.result;
}
module.exports.save=save;
