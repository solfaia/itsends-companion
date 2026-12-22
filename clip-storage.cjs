'use strict';
// Per-tenant settings on this desktop only. Changing the destination never moves old files.
const fs=require('fs'),path=require('path'),crypto=require('crypto');
const {spawn,spawnSync}=require('child_process');
const key=identity=>crypto.createHash('sha256').update(JSON.stringify(identity)).digest('hex');
function directory(value){if(typeof value!=='string'||!path.isAbsolute(value)||value.length>1500||/[\x00-\x1f]/.test(value))throw Error('Use an absolute existing folder path.');const real=fs.realpathSync(value);if(!fs.statSync(real).isDirectory())throw Error('Choose an existing directory.');return real;}
function writable(value){const root=directory(value),probe=path.join(root,'.content-machine-write-'+crypto.randomUUID());let fd;try{fd=fs.openSync(probe,'wx',0o600);fs.writeSync(fd,'');}catch{throw Error('The clip destination is not writable.');}finally{if(fd!==undefined){fs.closeSync(fd);fs.unlinkSync(probe);}}return root;}
function createClipStorage(configDir,identity){
 if(!identity?.origin||!identity?.tenant)throw Error('Local clip storage requires an exact API/tenant identity.');
 const root=fs.realpathSync(configDir),file=path.join(root,'clip-storage-'+key(identity)+'.json');
 const read=()=>{if(!fs.existsSync(file))return {schemaVersion:1,identity,folderPath:null};if(fs.lstatSync(file).isSymbolicLink()||fs.statSync(file).size>8192)throw Error('Invalid local clip storage settings.');const value=JSON.parse(fs.readFileSync(file,'utf8'));if(value.schemaVersion!==1||key(value.identity)!==key(identity))throw Error('Clip storage identity mismatch.');if(value.folderPath!==null&&(typeof value.folderPath!=='string'||!path.isAbsolute(value.folderPath)))throw Error('Invalid saved clip destination.');return value;};
 // Recordings in the itsends folder get their clips in itsends/Clips; any other recordings folder keeps Studio Clips.
 const clipsFor=recordings=>{const own=require('./visible-folder.cjs').rootOf(recordings);return own?path.join(own,'Clips'):path.join(recordings,'Studio Clips');};
 const get=recordingsDirectory=>{const value=read(),recordings=(recordingsDirectory||value.recordingsDirectory)?directory(recordingsDirectory||value.recordingsDirectory):null;return {folderPath:value.folderPath,effectiveFolderPath:value.folderPath||(recordings?clipsFor(recordings):null),usesDefault:value.folderPath===null,recordingsDirectory:recordings,inItsendsFolder:!value.folderPath&&!!recordings&&!!require('./visible-folder.cjs').rootOf(recordings),ownVideosFolderPath:value.folderPath||require('./visible-folder.cjs').where('Clips',{configDir:root}),appliesTo:'future-processing-jobs',existingFilesMoved:false,canChooseFolder:process.platform==='darwin',canOpenFolder:['darwin','win32','linux'].includes(process.platform)};};
 const set=(folderPath,recordingsDirectory)=>{const next=folderPath===null?null:writable(folderPath),temp=file+'.'+crypto.randomUUID()+'.tmp';fs.writeFileSync(temp,JSON.stringify({schemaVersion:1,identity,folderPath:next,recordingsDirectory:recordingsDirectory?directory(recordingsDirectory):read().recordingsDirectory||null},null,2)+'\n',{mode:0o600,flag:'wx'});fs.renameSync(temp,file);return get(recordingsDirectory);};
 const resolve=recordingsDirectory=>{const value=get(recordingsDirectory);return value.usesDefault?value.effectiveFolderPath:writable(value.effectiveFolderPath);};
 const remember=recordingsDirectory=>{const value=read();return set(value.folderPath,directory(recordingsDirectory));};
 // Clips of a person's own videos: the folder they chose, else itsends/Clips in their home folder, else next to the import.
 const resolveVideos=imports=>{const value=read();return value.folderPath?writable(value.folderPath):require('./visible-folder.cjs').folder('Clips',{configDir:root})||path.join(imports,'Studio Clips');};
 return {get,set,resolve,resolveVideos,remember};
}
async function chooseClipFolder(){if(process.platform!=='darwin')throw Error('Enter the full folder path on this system.');return new Promise((resolve,reject)=>{const p=spawn('/usr/bin/osascript',['-e','POSIX path of (choose folder with prompt "Choose where Content Machine saves finished clips")'],{shell:false,stdio:['ignore','pipe','pipe']});let out='';p.stdout.on('data',b=>out+=b);p.once('error',reject);p.once('exit',code=>code===0?resolve(out.trim()):resolve(null));});}
function openClipFolder(folderPath,{select=false}={}){const root=directory(folderPath),[command,args,options]=require('./visible-folder.cjs').openCommand(root,select);const r=spawnSync(command,args,{shell:false,encoding:'utf8',timeout:10000,...options});
 // explorer.exe reports 1 also when it opened the folder.
 if(r.error||(r.status!==0&&process.platform!=='win32'))throw Error('Open this path in your file manager: '+root);return {opened:true,folderPath:root};}
module.exports={createClipStorage,directory,writable,chooseClipFolder,openClipFolder};
