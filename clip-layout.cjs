'use strict';
// A view of finished exports, never a render or an upload. Private receipts stay in WORK.
const fs=require('fs'),path=require('path'),crypto=require('crypto');
const {spawnSync}=require('child_process');
const {completeCaptions,captionText,replaceText,writeVersions}=require('./post-versions.cjs');
const {clipFolder,checkManifest,folderIn,isFolder,isFile,there,text,json}=require('./package-files.cjs');
const {held}=require('./job-lock.cjs');
const hash=s=>crypto.createHash('sha256').update(s).digest('hex');
const read=f=>JSON.parse(fs.readFileSync(f,'utf8'));
function rewrite(value,aliases){if(typeof value==='string')return aliases[value]||value;if(Array.isArray(value))return value.map(v=>rewrite(v,aliases));if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,rewrite(v,aliases)]));return value;}
function transcriptText(document){
 const names=new Map((document.participants||[]).map(p=>[p.id,p.name||p.firstName||p.id]));let groups=[],current;
 for(const w of document.words){if(!Number.isFinite(w.start)||!Number.isFinite(w.end)||w.end<w.start||typeof w.word!=='string')throw Error('Invalid measured full transcript.');if(!current||current.speaker!==w.speaker||w.start-current.end>1.5||/[.!?]$/.test(current.words.at(-1))){current={start:w.start,end:w.end,speaker:w.speaker,words:[]};groups.push(current);}current.words.push(w.word.trim());current.end=Math.max(current.end,w.end);}
 return 'Full recording transcript · automatic speech recognition; review spelling and names.\n\n'+groups.map(g=>{const t=Math.max(0,Math.floor(g.start)),stamp=[Math.floor(t/3600),Math.floor(t%3600/60),t%60].map(n=>String(n).padStart(2,'0')).join(':');return `[${stamp}] ${names.get(g.speaker)||g.speaker||'Speaker'}\n${g.words.join(' ')}\n`;}).join('\n');
}
function readme(root,manifest){
 text(path.join(root,'README - START HERE.txt'),`${manifest.title}\n\nALL CLIPS: one numbered folder per clip. In it one folder per platform (Instagram, TikTok, YouTube, ...) with the right video and its caption, both videos, all captions in one file and the transcript.\nALL CLIPS/BY SPEAKER: the same clips separated by chosen participant name.\nREADY TO SEND: clean ZIPs for recipients; no internal instructions or source recordings.\nSOURCE: private original recordings and full transcript JSON.\nWORK: private rendering files, receipts and preserved previous layouts.\n\nFor agents: manifest.json identifies files, speakers and transcripts; get_clips_to_post {folderPath} shows what is not in the Calendar yet, plan_clips saves captions here and plans the posts. POSTING PLAN.md says when each one goes out.\n`);
}
// Fresh archives hold the finished files of each clip only: no raw recordings, receipts, posting plan, README, notes the
// person added or old ZIP contents. A clip folder the person deleted stays deleted.
function archives(root,manifest,{safeFile,clone}){
 const zipBase=manifest.date+' '+manifest.title.replace(/[^\p{L}\p{N} .-]/gu,''),ready=folderIn(root,'READY TO SEND'),bundle=path.join(folderIn(root,'WORK'),'combined-delivery');
 const here=manifest.clips.filter(c=>isFolder(root,clipFolder(c))),name=c=>c.number+'_'+c.slug;
 fs.rmSync(bundle,{recursive:true,force:true});
 try{
  for(const [label,clips] of [['ALL CLIPS',here],...manifest.participants.map(p=>[p.folder,here.filter(c=>c.speakers.includes(p.id))])]){
   folderIn(root,'WORK','combined-delivery',label);
   for(const c of clips){const to=folderIn(root,'WORK','combined-delivery',label,name(c));for(const relative of [...Object.values(c.files),c.wordsFile,clipFolder(c)+'/CAPTION.txt',clipFolder(c)+'/TRANSCRIPT.txt']){if(!relative||!fs.existsSync(path.join(root,relative)))continue;const destination=path.join(to,path.basename(relative));if(!fs.existsSync(destination))clone(safeFile(root,relative),destination);}}
  }
  const groups=[['COMPLETE PACKAGE',bundle,['ALL CLIPS',...manifest.participants.map(p=>p.folder)]],['ALL CLIPS',path.join(bundle,'ALL CLIPS'),here.map(name)],...manifest.participants.map(p=>[p.folder,bundle,[p.folder]])];
  for(const [label,cwd,names]of groups){
   const file=path.join(ready,zipBase+' - '+label+'.zip'),temp=file+'.tmp.zip';fs.rmSync(temp,{force:true});
   // ./ in front: a name such as "-T" is a folder, never an option of the zip program.
   const r=spawnSync('zip',['-0','-q','-r',temp,...new Set(names.map(n=>'./'+n)),'-x','*/.DS_Store','*/__MACOSX/*'],{cwd,encoding:'utf8',maxBuffer:1024*1024});
   if(r.status!==0)throw Error('ZIP creation failed: '+(r.stderr||r.error?.message||''));
   if(spawnSync('unzip',['-t',temp],{encoding:'utf8',maxBuffer:1024*1024}).status!==0)throw Error('ZIP integrity check failed.');
   fs.renameSync(temp,file);
  }
  return groups.length;
 }finally{fs.rmSync(bundle,{recursive:true,force:true});}
}
/**
 * New captions for some clips of a finished package: their texts, their platform folders and the ZIPs. No video,
 * receipt or plan changes, and no other clip. `clips` are {clip, short, keep}, already with the new captions.
 * Returns notes about what did not work and does not matter for posting.
 */
function writeCaptions(root,manifest,{clips},tools){
 checkManifest(manifest);
 const notes=[],last=read(tools.safeFile(root,'manifest.json')).clips,was=number=>last.find(c=>c.number===number);
 for(const {clip,short,keep} of clips){
  try{for(const part of [clip,short].filter(Boolean)){
   const before=was(part.number),dir=folderIn(root,clipFolder(part));Object.assign(part,completeCaptions(part));part.captionFile=clipFolder(part)+'/CAPTION.txt';
   replaceText(path.join(dir,'CAPTION.txt'),captionText(part),before&&was(clip.number)?.versions?captionText(before):undefined);
   // The speaker's own folder is a copy for handing over. It only follows when it is still there.
   for(const p of manifest.participants.filter(p=>part.speakers.includes(p.id)))if(isFolder(root,'ALL CLIPS','BY SPEAKER',p.folder,part.number+'_'+part.slug))replaceText(path.join(root,'ALL CLIPS','BY SPEAKER',p.folder,part.number+'_'+part.slug,'CAPTION.txt'),captionText(part),before&&captionText(before));
  }
  clip.versions=writeVersions(root,clipFolder(clip),clip,short,{before:was(clip.number),beforeShort:short&&was(short.number),keep});
  // A file that is open in another program (Windows) costs its text in the folder, never the post.
  }catch(error){if(/must not be a symlink|must be a real file|must stay inside/.test(error.message))throw error;notes.push('Clip '+clip.number+': its captions could not be saved in the folder. '+String(error.message).slice(0,160));}
 }
 json(path.join(root,'manifest.json'),manifest);readme(root,manifest);
 try{archives(root,manifest,tools);}catch(error){notes.push('The ZIP files for sending were not renewed: '+String(error.message).slice(0,200));}
 return notes;
}
function organizePackage(folderPath,{safeFile,fileHash,clone}){
 const root=fs.realpathSync(folderPath),manifest=checkManifest(read(safeFile(root,'manifest.json')));
 const plan=fs.existsSync(path.join(root,'posting-plan.json'))?read(safeFile(root,'posting-plan.json')):{schemaVersion:1,packageId:manifest.packageId,timeZone:manifest.timeZone,approvalRequired:true,entries:[]};
 const rawClone=clone;clone=(source,destination)=>{const relative=path.relative(root,destination);if(relative.startsWith('..')||path.isAbsolute(relative))throw Error('Delivery destination escapes package.');let dir=root;for(const part of relative.split(path.sep).slice(0,-1)){dir=path.join(dir,part);if(fs.existsSync(dir)&&fs.lstatSync(dir).isSymbolicLink())throw Error('Delivery directory must not be a symlink.');fs.mkdirSync(dir,{recursive:true});}if(fs.existsSync(destination)&&fs.lstatSync(destination).isSymbolicLink())throw Error('Delivery file must not be a symlink.');return rawClone(source,destination);};
 if(plan.packageId!==manifest.packageId)throw Error('Invalid clip delivery package.');
 for(const name of ['WORK','ALL CLIPS','READY TO SEND'])folderIn(root,name);
 if(fs.existsSync(path.join(root,'WORK','import.lock'))||held(path.join(root,'WORK','clips-sync.lock')))throw Error('Cannot organize a package while an import/sync lock exists.');
 for(const name of ['import-receipt.json','clips-sync.json']){const f=path.join(root,'WORK',name);if(fs.existsSync(f)&&read(f).pendingUpload)throw Error('Reconcile uncertain upload before organizing.');}
 // `layoutUnfinished` marks a move that was interrupted: the next run finishes it instead of taking it for done.
 const resumed=manifest.layoutUnfinished||null,migration=manifest.layoutVersion!==2||Boolean(resumed),backup=(...parts)=>folderIn(root,'WORK','previous-layout',...parts),found=file=>{try{return fs.lstatSync(file);}catch{return null;}},once=(source,name)=>{const copy=path.join(backup(),name);if(!found(copy))clone(source,copy);};
 const preserve=relative=>{const source=path.join(root,relative);if(!fs.existsSync(source))return;const up=path.dirname(relative),destination=path.join(up==='.'?backup():backup(up),path.basename(relative));if(found(destination)){if(resumed)return;throw Error('Previous layout backup exists; reconcile before migrating.');}fs.renameSync(source,destination);};
 // A clip whose videos the person removed is gone. The others move on without it.
 const here=manifest.clips.filter(c=>there(root,c));if(!here.length)throw Error('The videos of these clips are no longer in this folder.');
 // Validate every original export before changing the manifest or receipts.
 for(const c of here){if(!c.transcript||!['instagram','x','linkedin'].every(p=>c.captions?.[p]))throw Error('Invalid clip caption/identity.');for(const [fmt,relative]of Object.entries(c.files)){if(!['9x16','16x9'].includes(fmt)||fileHash(safeFile(root,relative))!==c.sha256[fmt])throw Error('The '+fmt+' video of clip '+c.number+' is not the one itsends made: it was changed or damaged.');}}
 const aliases={},oldDirectories=new Set((resumed||[]).filter(d=>typeof d==='string'&&/^ALL CLIPS\/[^/\\]+$/.test(d)&&!d.includes('..')));
 for(const c of here){const directory=clipFolder(c);folderIn(root,directory);for(const [fmt,old]of Object.entries(c.files)){const relative=directory+'/'+c.number+'_'+c.slug+'_'+fmt+'.mp4';clone(safeFile(root,old),path.join(root,relative));if(relative!==old){aliases[old]=relative;oldDirectories.add(path.dirname(old));}c.files[fmt]=relative;}
  if(c.wordsFile){const old=c.wordsFile,relative=directory+'/'+c.number+'_'+c.slug+'.words.json';clone(safeFile(root,old),path.join(root,relative));if(old!==relative)aliases[old]=relative;c.wordsFile=relative;}
  Object.assign(c,completeCaptions(c));text(path.join(root,directory,'CAPTION.txt'),captionText(c));text(path.join(root,directory,'TRANSCRIPT.txt'),c.transcript+'\n');
  c.captionFile=directory+'/CAPTION.txt';c.transcriptFile=directory+'/TRANSCRIPT.txt';
 }
 // One folder per platform inside each clip, with its video and caption. A short cut (01s) is part of clip 01.
 for(const c of here)if(!c.number.endsWith('s'))c.versions=writeVersions(root,'ALL CLIPS/'+c.number+'_'+c.slug,c,here.find(s=>s.number===c.number+'s'));
 const nextPlan=rewrite(plan,aliases);
 // Keep the original import digest meaningful: normalize only renamed files, never captions,
 // account IDs, dates, hashes or identities. Existing drafts/assets are reused unchanged.
 for(const name of ['import-receipt.json','clips-sync.json']){const f=path.join(root,'WORK',name);if(!fs.existsSync(f))continue;const receipt=read(f);if(receipt.pendingUpload)throw Error('Reconcile uncertain upload before organizing.');if(migration)once(f,name);
  if(name==='import-receipt.json'){receipt.fileAliases=receipt.fileAliases||{};for(const [old,relative]of Object.entries(aliases)){receipt.fileAliases[relative]=receipt.fileAliases[old]||old;const c=manifest.clips.find(c=>Object.values(c.files).includes(relative));if(!c)continue;const fmt=Object.keys(c.files).find(fmt=>c.files[fmt]===relative),id=receipt.assets[hash(old+'|'+c.sha256[fmt])];if(id)receipt.assets[hash(relative+'|'+c.sha256[fmt])]=id;}}
  else{for(const key of ['assets','enriched'])if(receipt[key])receipt[key]=Object.fromEntries(Object.entries(receipt[key]).map(([file,v])=>[aliases[file]||file,v]));if(receipt.plan)receipt.plan=rewrite(receipt.plan,aliases);}
  json(f,receipt);
 }
 if(migration){once(path.join(root,'manifest.json'),'manifest.json');if(found(path.join(root,'posting-plan.json')))once(path.join(root,'posting-plan.json'),'posting-plan.json');}
 manifest.layoutVersion=2;if(migration)manifest.layoutUnfinished=[...oldDirectories];manifest.delivery={allClips:'ALL CLIPS',bySpeaker:'ALL CLIPS/BY SPEAKER',archives:'READY TO SEND',source:'SOURCE',transcriptFiles:manifest.delivery?.transcriptFiles||[]};
 const combined='SOURCE/word-transcript.json';if(fs.existsSync(path.join(root,combined))){const doc=read(safeFile(root,combined));if(doc.wordTimestamps!==true||doc.timebase!=='recording-seconds'||!Array.isArray(doc.words)||!doc.words.length)throw Error('Full transcript requires measured recording-time words.');text(path.join(root,'SOURCE/FULL TRANSCRIPT.txt'),transcriptText(doc));manifest.delivery.transcriptFiles=[combined,'SOURCE/FULL TRANSCRIPT.txt'];}
 const sessionFile='SOURCE/session.json';if(fs.existsSync(path.join(root,sessionFile))){const session=read(safeFile(root,sessionFile));manifest.delivery.recordingFiles=(session.exports||[]).filter(e=>Array.isArray(e.trackIds)&&e.trackIds.length>1&&fs.existsSync(path.join(root,'SOURCE',e.file))).map(e=>{const relative='SOURCE/'+e.file;safeFile(root,relative);return relative;});}
 // The plan first: with the old manifest an interrupted move simply starts again.
 json(path.join(root,'posting-plan.json'),nextPlan);json(path.join(root,'manifest.json'),manifest);
 if(migration){for(const d of oldDirectories)if(d!=='ALL CLIPS'&&d.startsWith('ALL CLIPS/'))preserve(d);preserve('BY SPEAKER');preserve('ALL CLIPS/CAPTIONS.md');preserve('READY TO SEND');}
 for(const p of manifest.participants){folderIn(root,'ALL CLIPS','BY SPEAKER',p.folder);const selected=here.filter(c=>c.speakers.includes(p.id));for(const c of selected){const dest=folderIn(root,'ALL CLIPS','BY SPEAKER',p.folder,c.number+'_'+c.slug);for(const relative of [...Object.values(c.files),...(c.wordsFile?[c.wordsFile]:[])])clone(safeFile(root,relative),path.join(dest,path.basename(relative)));for(const relative of [c.captionFile,c.transcriptFile])text(path.join(dest,path.basename(relative)),fs.readFileSync(safeFile(root,relative)));}}
 const groups=archives(root,manifest,{safeFile,clone});
 readme(root,manifest);
 if(manifest.layoutUnfinished){delete manifest.layoutUnfinished;json(path.join(root,'manifest.json'),manifest);}
 return {folderPath:root,clips:manifest.clips.length,videos:manifest.clips.length*2,speakers:manifest.participants.map(p=>p.folder),archives:groups,layoutVersion:2};
}
module.exports={organizePackage,writeCaptions,rewrite,transcriptText};
