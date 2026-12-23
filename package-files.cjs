'use strict';
// A clip folder can come from somebody else, and its manifest.json is only a file. So itsends checks every name in it
// first and only ever writes inside that folder: a link in the place of a file or a folder is never followed.
const fs=require('fs'),path=require('path'),{spawnSync}=require('child_process');

const clipFolder=c=>'ALL CLIPS/'+c.number+'_'+c.slug;
/** Stops at a manifest whose names could lead out of its folder. Nothing has been written yet. */
function checkManifest(m){
 if(m?.schemaVersion!==1||typeof m.packageId!=='string'||!m.packageId||!Array.isArray(m.clips)||!m.clips.length||!Array.isArray(m.participants))throw Error('This is not a finished clip folder.');
 if(!/^\d{4}-\d{2}-\d{2}$/.test(m.date||'')||typeof m.title!=='string')throw Error('This clip folder has no real date or title.');
 for(const c of m.clips)if(!/^\d{2}s?$/.test(c?.number||'')||!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(c.slug||'')||!Array.isArray(c.speakers)||!c.files||typeof c.files!=='object')throw Error('This clip folder names a clip in a way itsends does not use. Nothing was written.');
 for(const p of m.participants)if(typeof p?.folder!=='string'||!p.folder||/^\.|[\\/:*?"<>|\x00-\x1f]/.test(p.folder))throw Error('Invalid speaker folder.');
 return m;
}
/** The folder root/…parts, made when it is missing. Every step has to be a real folder. */
function folderIn(root,...parts){
 let dir=root;
 for(const part of parts.flatMap(p=>String(p).split('/'))){
  if(!part||part==='.'||part==='..'||/[\\\x00]/.test(part))throw Error('A package folder must stay inside its package.');
  dir=path.join(dir,part);let found=null;try{found=fs.lstatSync(dir);}catch{}
  if(!found)fs.mkdirSync(dir);else if(!found.isDirectory())throw Error('Delivery directory must not be a symlink or a file: '+part);
 }
 return dir;
}
/** Looks only: is root/…parts there, with no link on the way? */
function real(root,parts,kind){let at=root;const steps=parts.flatMap(p=>String(p).split('/'));try{return steps.every((part,i)=>{at=path.join(at,part);const found=fs.lstatSync(at);return part!=='..'&&(i===steps.length-1&&kind==='file'?found.isFile():found.isDirectory());});}catch{return false;}}
const isFolder=(root,...parts)=>real(root,parts,'folder'),isFile=(root,...parts)=>real(root,parts,'file');
/** Both videos of a clip are really in the folder. */
const there=(root,c)=>Boolean(c)&&['9x16','16x9'].every(shape=>typeof c.files[shape]==='string'&&isFile(root,c.files[shape]));
/** Writes a text again. Removing it first removes a link itself, and wx never writes through one. */
function text(file,body){fs.rmSync(file,{force:true});fs.writeFileSync(file,body,{mode:0o600,flag:'wx'});}
function json(file,value){text(file+'.tmp',JSON.stringify(value,null,2)+'\n');fs.renameSync(file+'.tmp',file);}
/** A second copy of a video, complete or not there at all. A Mac and some other disks share the space. */
function duplicate(source,destination){
 const part=path.join(path.dirname(destination),'.'+path.basename(destination)+'.part');fs.rmSync(part,{force:true});
 try{
  const shared=process.platform==='darwin'&&spawnSync('/bin/cp',['-c',source,part]).status===0;
  if(!shared){fs.rmSync(part,{force:true});fs.copyFileSync(source,part,fs.constants.COPYFILE_FICLONE);}
  fs.renameSync(part,destination);return shared?'apfs-clone':'copy-or-clone';
 }finally{fs.rmSync(part,{force:true});}
}
module.exports={clipFolder,checkManifest,folderIn,isFolder,isFile,there,text,json,duplicate};
