'use strict';
// The folder people can find: "itsends" in their home folder, with one subfolder for each kind of work. Until 0.86.0
// finished clips and films ended in the hidden ~/.itsends. Not on the Desktop or in Documents: macOS asks for permission
// there, and iCloud can upload what is in them. ITSENDS_FOLDER chooses another place. On a customer's cloud computer
// nobody opens folders, so nothing changes there.
// People move folders. folder.json in the settings folder remembers where it is and its id, so a moved folder is found
// again in the usual places, and a disk that is away for a while is not forgotten.
const fs=require('fs'),path=require('path'),os=require('os'),crypto=require('crypto');
const {spawnSync}=require('child_process');
const MARKER='.itsends-folder',NAMES=['itsends','itsends files'],RECORDINGS=['Meetings','Demos','Reactions'],KINDS=[...RECORDINGS,'Clips','Films'];
const USUAL=['','Desktop','Documents','Movies','Videos','Downloads','Pictures'];
const isCloud=configDir=>configDir?require('./cloud.cjs').active(configDir):process.env.ITSENDS_CLOUD==='1';
const marked=dir=>{try{return fs.statSync(path.join(dir,MARKER)).isFile();}catch{return false;}};
const idOf=dir=>{try{return /^id: ([0-9a-f-]{36})$/m.exec(fs.readFileSync(path.join(dir,MARKER),'utf8'))?.[1]||null;}catch{return null;}};
// Somebody's own folder that happens to be called "itsends" is never used: only an empty one, or one we marked before.
function ours(dir){try{if(!fs.statSync(dir).isDirectory())return false;const names=fs.readdirSync(dir).filter(n=>n!=='.DS_Store'&&n!=='desktop.ini');return !names.length||names.includes(MARKER);}catch{return false;}}
const taken=dir=>{try{fs.lstatSync(dir);return true;}catch{return false;}};
const stateFile=o=>o.configDir?path.join(o.configDir,'folder.json'):null;
function readState(o){try{const v=JSON.parse(fs.readFileSync(stateFile(o),'utf8'));return typeof v.path==='string'&&path.isAbsolute(v.path)?v:{};}catch{return {};}}
function saveState(o,change){const file=stateFile(o);if(!file)return;try{const temp=file+'.'+crypto.randomUUID()+'.tmp';fs.writeFileSync(temp,JSON.stringify({schemaVersion:1,...readState(o),...change},null,2)+'\n',{mode:0o600,flag:'wx'});fs.renameSync(temp,file);}catch{}}
/** The disk a path is on is not connected right now (an external drive, a network drive). */
function away(dir,platform=process.platform){
 const disk=platform==='win32'?path.win32.parse(dir).root:(/^\/Volumes\/[^/]+|^\/(?:run\/)?media\/[^/]+\/[^/]+|^\/mnt\/[^/]+/.exec(dir)||[])[0];
 return !!disk&&!fs.existsSync(disk);
}
// The person moved or renamed it: look in the usual places, once, only at names it can have.
function search(state,home){
 const same=dir=>marked(dir)&&(!state.id||idOf(dir)===state.id),parent=path.dirname(state.path),names=[...new Set([path.basename(state.path),...NAMES])];
 for(const base of new Set([parent,...USUAL.map(name=>path.join(home,name))]))for(const name of names)if(same(path.join(base,name)))return path.join(base,name);
 try{for(const e of fs.readdirSync(parent,{withFileTypes:true}))if(e.isDirectory()&&!e.name.startsWith('.')&&e.name!=='Library'&&!USUAL.includes(e.name)&&same(path.join(parent,e.name)))return path.join(parent,e.name);}catch{}
 return null;
}
function place(o={}){
 const {env=process.env,home=os.homedir()}=o,chosen=env.ITSENDS_FOLDER;if(chosen)return path.isAbsolute(chosen)?chosen:null;
 const state=readState(o);
 if(state.path){if(marked(state.path))return state.path;if(!away(state.path)){const found=search(state,home);if(found)return found;}}
 return NAMES.map(name=>path.join(home,name)).find(dir=>!taken(dir)||ours(dir))||null;
}
/** The path without creating anything, or null when there is none (a cloud computer, or both names belong to someone). */
function where(kind,options={}){if(isCloud(options.configDir))return null;const root=place(options);return root&&(kind?path.join(root,kind):root);}
/** Creates the folder when needed and returns its real path. null: use the old place; finished work must never fail over this. */
function folder(kind,options={}){
 const root=where(null,options);if(!root)return null;
 try{
  const own=!!(options.env||process.env).ITSENDS_FOLDER,state=readState(options);
  fs.mkdirSync(root,{recursive:true,mode:0o700});const real=fs.realpathSync(root);
  if(!own&&!ours(real))return null;
  const marker=path.join(real,MARKER);let id=idOf(real);
  if(!id){id=crypto.randomUUID();fs.writeFileSync(marker,'itsends keeps recordings, finished clips and films in this folder. You can move or delete the files in it.\nTo keep the whole folder somewhere else, ask your assistant to move the itsends folder.\nid: '+id+'\n',{mode:0o600});}
  const target=kind?path.join(real,kind):real;fs.mkdirSync(target,{recursive:true,mode:0o700});fs.accessSync(target,fs.constants.W_OK);
  if(!own&&!(state.path&&state.path!==root&&away(state.path))){
   if(state.path!==root||state.id!==id)saveState(options,{path:root,id});
   // Once, so that a person who takes it out of the sidebar never finds it there again.
   if(options.configDir&&readState(options).sidebar===undefined)saveState(options,{sidebar:addToSidebar(real,options)});
  }
  return fs.realpathSync(target);
 }catch{return null;}
}
/** The itsends folder a recordings folder belongs to (itself, or the parent of Meetings, Demos, Reactions), or null. */
function rootOf(dir){if(marked(dir))return dir;const parent=path.dirname(dir);return RECORDINGS.includes(path.basename(dir))&&marked(parent)?parent:null;}
/** What doctor and the agents report: ok, not-created, moved, disk-away or not-possible. Changes nothing. */
function status(options={}){
 if(isCloud(options.configDir))return {status:'cloud',folderPath:null,message:'A cloud computer has no visible folder. Finished files are in the itsends Library.'};
 const state=readState(options),root=place(options),folders=root?KINDS.filter(kind=>fs.existsSync(path.join(root,kind))):[];
 if(!root)return {status:'not-possible',folderPath:null,message:'There is no free place for the itsends folder in the home folder. Choose one with move_itsends_folder.'};
 if(state.path&&state.path!==root&&away(state.path))return {status:'disk-away',folderPath:root,usualFolder:state.path,folders,message:'The disk with the itsends folder is not connected. Until it is back, new files go to '+root+'.'};
 if(!marked(root))return {status:'not-created',folderPath:root,folders,message:'It is made the first time something is saved.'};
 return {status:state.path&&state.path!==root?'moved':'ok',folderPath:root,folders,...(state.path&&state.path!==root?{message:'The folder was moved. itsends found it and uses the new place.'}:{})};
}
/** Once on each computer: the folder is there before the first recording asks for it. Someone who deletes it later never gets it back uninvited. */
function prepare(options={}){if(isCloud(options.configDir)||readState(options).path||(options.env||process.env).ITSENDS_FOLDER)return false;return KINDS.map(kind=>folder(kind,options)).every(Boolean);}
/** For doctor and check_companion_setup: the status, and a moved folder is remembered in its new place right away. */
function check(options={}){const now=status(options);if(now.status==='moved')folder(null,options);return now;}
// Something is being written there: a clip or film that is being put together, a watcher, or a recording of the last minutes.
function busy(root,now=Date.now()){
 const list=dir=>{try{return fs.readdirSync(dir);}catch{return [];}};
 if(fs.existsSync(path.join(root,'.clip-companion','watch.lock')))return 'The companion is watching this folder (watch-recordings). Stop it first.';
 if(['Clips','Films'].some(kind=>list(path.join(root,kind)).some(n=>n.endsWith('.building'))))return 'A clip or film is being saved right now. Try again when it is done.';
 for(const kind of RECORDINGS)for(const take of list(path.join(root,kind)))try{if(now-fs.statSync(path.join(root,kind,take,'session.json')).mtimeMs<120000)return 'A recording was written there a moment ago. Try again in two minutes.';}catch{}
 return null;
}
/**
 * Keeps the itsends folder somewhere else from now on. `target` is the place to put it in (an external drive), or an
 * itsends folder the person already moved there. On the same disk everything moves at once. To another disk nothing is
 * copied or deleted: new files go there, and the person moves the earlier ones when they like.
 */
function moveTo(target,options={}){
 if(isCloud(options.configDir))throw Error('A cloud computer has no visible itsends folder.');
 if((options.env||process.env).ITSENDS_FOLDER)throw Error('ITSENDS_FOLDER decides the place on this computer. Change it there.');
 const real=require('./clip-storage.cjs').writable(target);
 if(marked(real)){saveState(options,{path:real,id:idOf(real)});return {folderPath:real,moved:false,message:'itsends uses this folder from now on.'};}
 const current=place(options),had=!!current&&marked(current),dest=path.join(real,'itsends');
 if(had&&(real+path.sep).startsWith(fs.realpathSync(current)+path.sep))throw Error('Choose a place outside the itsends folder.');
 if(taken(dest)&&!marked(dest))throw Error('There is already something called "itsends" in that place. Choose another place or rename it.');
 let moved=false;
 if(had&&!taken(dest)){
  const reason=busy(current,options.now);if(reason)throw Error(reason);
  if(!fs.lstatSync(current).isSymbolicLink())try{fs.renameSync(current,dest);moved=true;}catch(error){if(error.code!=='EXDEV')throw Error('The folder could not be moved: '+error.message);}
 }
 if(!marked(dest)){fs.mkdirSync(dest,{recursive:true,mode:0o700});fs.writeFileSync(path.join(dest,MARKER),'itsends keeps recordings, finished clips and films in this folder.\nid: '+crypto.randomUUID()+'\n',{mode:0o600});}
 saveState(options,{path:dest,id:idOf(dest)});
 return {folderPath:dest,moved,...(had&&!moved?{earlierFiles:current}:{}),message:moved?'Moved, with everything in it.':had?'New files go there. It is on another disk, so the earlier files stay in '+current+'. The person can drag them over; nothing depends on it.':'New files go there.',browser:'If you record in the browser, Record asks once more for the folder.'};
}
// Every recording, its transcript in Knowledge and its clips share one id (takeId). Names are for people and may change;
// the id is what connects the two sides, so a renamed recording folder is still found through its session.json.
function takeOf(dir){
 const named=/(?:^| · )recording_([a-zA-Z0-9-]{8,80})$/.exec(path.basename(dir));if(named)return named[1];
 try{const f=fs.openSync(path.join(dir,'session.json'),'r');try{const b=Buffer.alloc(4096);return /"takeId"\s*:\s*"([a-zA-Z0-9-]{8,80})"/.exec(b.toString('utf8',0,fs.readSync(f,b,0,4096,0)))?.[1]||null;}finally{fs.closeSync(f);}}catch{return null;}
}
const folders=dir=>{try{return fs.readdirSync(dir,{withFileTypes:true}).filter(e=>e.isDirectory()&&!e.name.startsWith('.')&&!e.name.endsWith('.building')).map(e=>path.join(dir,e.name));}catch{return [];}};
/** Where one recording and the clips made from it are on this computer, by the takeId Knowledge gives. */
function locate(takeId,options={}){
 if(!/^[a-zA-Z0-9-]{8,80}$/.test(String(takeId||'')))throw Error('takeId must be the id of a recording, from Knowledge → Meetings or list_recordings.');
 const root=where(null,options),none={takeId,recordingPath:null,clipPaths:[]};if(!root||!marked(root))return none;
 const all=RECORDINGS.flatMap(kind=>folders(path.join(root,kind))),recordingPath=all.find(dir=>dir.endsWith('recording_'+takeId))||all.find(dir=>takeOf(dir)===takeId)||null;
 const clipPaths=folders(path.join(root,'Clips')).filter(dir=>{try{return JSON.parse(fs.readFileSync(path.join(dir,'manifest.json'),'utf8')).recordingId===takeId;}catch{return false;}});
 return {takeId,recordingPath,clipPaths};
}
/** The newest recordings, clips and films, for an assistant that looks for something. Names and places only. */
function contents(options={},limit=20){
 const root=where(null,options);if(!root||!marked(root))return {};
 return Object.fromEntries(KINDS.map(kind=>{let names=[];try{names=fs.readdirSync(path.join(root,kind),{withFileTypes:true}).filter(e=>!e.name.startsWith('.')&&!e.name.endsWith('.building')).map(e=>e.name).sort().reverse();}catch{}return [kind,{count:names.length,newest:names.slice(0,limit).map(name=>path.join(root,kind,name))}];}));
}
// PowerShell reads the folder from the environment, so no name can become a command. The check comes first, because
// "pintohome" on a pinned folder can unpin it.
const PIN="$p=$env:ITSENDS_SIDEBAR;$s=New-Object -ComObject shell.application;function Has{@($s.Namespace('shell:::{679f85cb-0220-4080-b29b-5540cc05aab6}').Items()|Where-Object{$_.Path -eq $p}).Count -gt 0};if(Has){'already'}else{$s.Namespace($p).Self.InvokeVerb('pintohome');Start-Sleep -Milliseconds 900;if(Has){'added'}else{'failed'}}";
function sidebarCommand(dir,platform=process.platform){
 if(platform==='darwin')return ['/usr/bin/osascript',['-l','JavaScript',path.join(__dirname,'sidebar-mac.js'),'add',dir],{}];
 if(platform==='win32')return ['powershell.exe',['-NoProfile','-NonInteractive','-Command',PIN],{ITSENDS_SIDEBAR:dir}];
 return null;
}
/** Puts the folder in Finder Favorites or Quick access: added, already, failed, or manual (no way on this system). */
function addToSidebar(dir,options={}){
 if(options.addToSidebar)return options.addToSidebar(dir);
 // The sidebar belongs to the signed-in person, not to a test's or another account's home folder.
 let real;try{real=fs.realpathSync(os.userInfo().homedir)===fs.realpathSync(options.home||os.homedir());}catch{real=false;}
 const command=real&&sidebarCommand(dir);if(!command)return 'manual';
 const r=spawnSync(command[0],command[1],{encoding:'utf8',timeout:12000,windowsHide:true,env:{...process.env,...command[2]}}),said=String(r.stdout||'').trim().split('\n').pop();
 return ['added','already'].includes(said)?said:'failed';
}
function howToFind(platform=process.platform){
 return platform==='darwin'?'In Finder: menu Go → Home, then the folder "itsends".':platform==='win32'?'In File Explorer: click the address bar, type %USERPROFILE%, press Enter, then the folder "itsends".':'In your home folder: the folder "itsends".';
}
// The step by hand, when addToSidebar did not work.
function howToKeep(platform=process.platform){
 return platform==='darwin'?'To always see it on the left in Finder: drag the folder "itsends" into Favorites.':platform==='win32'?'To always see it on the left in File Explorer: right-click the folder "itsends" and choose "Pin to Quick access".':'To always see it on the left: right-click the folder "itsends" and add it to the bookmarks.';
}
/** The command that opens a folder, or (select) shows it selected inside its parent, ready to be dragged or right-clicked. */
function openCommand(dir,select=false,platform=process.platform){
 if(platform==='darwin')return ['/usr/bin/open',select?['-R',dir]:[dir],{}];
 if(platform==='win32')return ['explorer.exe',[select?'/select,"'+dir+'"':'"'+dir+'"'],{windowsVerbatimArguments:true}];
 return ['xdg-open',[select?path.dirname(dir):dir],{}];
}
const clean=value=>String(value||'').replace(/[^\p{L}\p{N} .,!'()&-]/gu,' ').replace(/\s+/g,' ').replace(/^[ .]+|[ .]+$/g,'').slice(0,80).trim();
const PLATFORM={instagram:'Instagram',tiktok:'TikTok',youtube:'YouTube',facebook:'Facebook',x:'X',linkedin:'LinkedIn'};
/** Copies the finished film files of one render to Films/<date> · <title>, named like recordings and clips (docs/FILE_ORGANIZATION.md). The render's own folder stays as it is. */
function saveFilm(result,options={}){
 const versions=result?.versions?Object.entries(result.versions):result?.handoffManifest&&result.path?[[null,result]]:[];
 const films=versions.filter(([,v])=>v?.path&&fs.existsSync(v.path));if(!films.length)return null; // a lip-sync test is no film
 const parent=folder('Films',options);if(!parent)return null;
 let story={};try{story=JSON.parse(fs.readFileSync(path.join(path.dirname(films[0][1].path),'story.json'),'utf8'));}catch{}
 const title=clean(options.title||story.title||story.brand?.name)||'Film',day=(options.now||new Date()).toLocaleDateString('en-CA');
 let dir,n=1;do{dir=path.join(parent,day+' · '+title+(n>1?' '+n:''));n++;}while(taken(dir)&&n<1000);
 const building=dir+'.building';fs.rmSync(building,{recursive:true,force:true});fs.mkdirSync(building,{mode:0o700});
 try{
  const copy=(from,name)=>{fs.copyFileSync(from,path.join(building,name),fs.constants.COPYFILE_FICLONE);return name;};
  const files=films.map(([platform,v])=>copy(v.path,title+(platform?' - '+(PLATFORM[platform]||clean(platform)):'')+path.extname(v.path)));
  if(result.guide?.filePath&&fs.existsSync(result.guide.filePath))files.push(copy(result.guide.filePath,title+' - Guide.pdf'));
  fs.renameSync(building,dir);return {folderPath:dir,files,howToFind:howToFind()};
 }catch(error){fs.rmSync(building,{recursive:true,force:true});throw error;}
}
const inSidebar=options=>['added','already'].includes(readState(options).sidebar);
module.exports={inSidebar,KINDS,RECORDINGS,MARKER,where,folder,rootOf,status,prepare,check,moveTo,contents,locate,addToSidebar,sidebarCommand,away,howToFind,howToKeep,openCommand,saveFilm};
