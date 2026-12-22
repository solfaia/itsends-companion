'use strict';
// The folder people can find: "itsends" in their home folder, with Clips and Films. Until 0.86.0 both ended in the hidden
// ~/.itsends. Not on the Desktop or in Documents: macOS asks for permission there, and iCloud can upload what is in them.
// ITSENDS_FOLDER chooses another place. On a customer's cloud computer nobody opens folders, so nothing changes there.
const fs=require('fs'),path=require('path'),os=require('os');
const MARKER='.itsends-folder',NAMES=['itsends','itsends files'],KINDS=['Clips','Films'];
const isCloud=configDir=>configDir?require('./cloud.cjs').active(configDir):process.env.ITSENDS_CLOUD==='1';
// Somebody's own folder that happens to be called "itsends" is never used: only an empty one, or one we marked before.
function ours(dir){try{if(!fs.statSync(dir).isDirectory())return false;const names=fs.readdirSync(dir).filter(n=>n!=='.DS_Store'&&n!=='desktop.ini');return !names.length||names.includes(MARKER);}catch{return false;}}
const taken=dir=>{try{fs.lstatSync(dir);return true;}catch{return false;}};
function place({env=process.env,home=os.homedir()}={}){
 const chosen=env.ITSENDS_FOLDER;if(chosen)return path.isAbsolute(chosen)?chosen:null;
 return NAMES.map(name=>path.join(home,name)).find(dir=>!taken(dir)||ours(dir))||null;
}
/** The path without creating anything, or null when there is none (a cloud computer, or both names belong to someone). */
function where(kind,options={}){if(isCloud(options.configDir))return null;const root=place(options);return root&&(kind?path.join(root,kind):root);}
/** Creates the folder when needed and returns its real path. null: use the old place; a finished clip must never fail over this. */
function folder(kind,options={}){
 const root=where(null,options);if(!root)return null;
 try{
  fs.mkdirSync(root,{recursive:true,mode:0o700});const real=fs.realpathSync(root);
  if(!options.env?.ITSENDS_FOLDER&&!process.env.ITSENDS_FOLDER&&!ours(real))return null;
  const marker=path.join(real,MARKER);if(!fs.existsSync(marker))fs.writeFileSync(marker,'itsends keeps finished clips and films in this folder. You can move or delete the files in it.\n',{mode:0o600});
  const target=kind?path.join(real,kind):real;fs.mkdirSync(target,{recursive:true,mode:0o700});fs.accessSync(target,fs.constants.W_OK);
  return fs.realpathSync(target);
 }catch{return null;}
}
function howToFind(platform=process.platform){
 return platform==='darwin'?'In Finder: menu Go → Home, then the folder "itsends".':platform==='win32'?'In File Explorer: click the address bar, type %USERPROFILE%, press Enter, then the folder "itsends".':'In your home folder: the folder "itsends".';
}
// Apps cannot do this step for people: macOS has no public way, and the Windows one is undocumented and can unpin again.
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
/** Copies the finished film files of one render to Films/<date> <title>. The render's own folder stays as it is. */
function saveFilm(result,options={}){
 const versions=result?.versions?Object.entries(result.versions):result?.handoffManifest&&result.path?[[null,result]]:[];
 const films=versions.filter(([,v])=>v?.path&&fs.existsSync(v.path));if(!films.length)return null; // a lip-sync test is no film
 const parent=folder('Films',options);if(!parent)return null;
 let story={};try{story=JSON.parse(fs.readFileSync(path.join(path.dirname(films[0][1].path),'story.json'),'utf8'));}catch{}
 const title=clean(options.title||story.title||story.brand?.name)||'Film',day=(options.now||new Date()).toLocaleDateString('en-CA');
 let dir,n=1;do{dir=path.join(parent,day+' '+title+(n>1?' '+n:''));n++;}while(taken(dir)&&n<1000);
 const building=dir+'.building';fs.rmSync(building,{recursive:true,force:true});fs.mkdirSync(building,{mode:0o700});
 try{
  const copy=(from,name)=>{fs.copyFileSync(from,path.join(building,name),fs.constants.COPYFILE_FICLONE);return name;};
  const files=films.map(([platform,v])=>copy(v.path,title+(platform?' - '+(PLATFORM[platform]||clean(platform)):'')+path.extname(v.path)));
  if(result.guide?.filePath&&fs.existsSync(result.guide.filePath))files.push(copy(result.guide.filePath,title+' - Guide.pdf'));
  fs.renameSync(building,dir);return {folderPath:dir,files,howToFind:howToFind()};
 }catch(error){fs.rmSync(building,{recursive:true,force:true});throw error;}
}
module.exports={KINDS,where,folder,howToFind,howToKeep,openCommand,saveFilm};
