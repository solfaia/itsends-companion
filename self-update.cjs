'use strict';
// Companion self-update (docs/COMPANION_SELF_UPDATE.md).
//
// update_companion checks npm for a newer version and, when there is one, installs it next to the running copy:
// 1. Reads https://registry.npmjs.org/itsends/latest (fixed address, HTTPS only, nothing from the account). Published
//    npm versions can't be changed afterwards, and the code is public.
// 2. Accepts only this package's name, a plain x.y.z version newer than the running one, that is not withdrawn
//    (deprecated), and the archive at its one fixed address on the same registry.
// 3. Downloads at most 10 MB and checks the archive's SHA-512 against npm's before anything is unpacked.
// 4. Lists the archive first: only regular files and folders under package/, no "..", no absolute paths, no links.
// 5. Unpacks into <home>/versions/<version>/, checks that its package.json names the same package and version, then
//    points <home>/current at it (a symlink swapped in one rename). The old copy stays, so going back is one rename;
//    only the newest three versions are kept.
// The new code runs only after the MCP host restarts the companion; this process keeps running the old code.
// <home> is ~/.local/share/itsends-companion (ITSENDS_COMPANION_HOME overrides it). It never touches profiles, keys
// or anything outside <home>. It runs no install scripts and needs no npm (the companion has no dependencies).
const fs=require('node:fs');
const fsp=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const crypto=require('node:crypto');
const {execFile}=require('node:child_process');

const REGISTRY='https://registry.npmjs.org';
const NAME='itsends';
const MANIFEST=REGISTRY+'/'+NAME+'/latest';
// Copies downloaded from itsends.app carry the older name. It is the same code, so both count as ours.
const NAMES=new Set([NAME,'@solfaia/itsends-companion']);
const MAX_BYTES=10*1024*1024; // the archive is about 1 MB of code and holds no media
const KEEP=3;
const VERSION_RE=/^(\d{1,4})\.(\d{1,4})\.(\d{1,4})$/;

const home=()=>process.env.ITSENDS_COMPANION_HOME||path.join(os.homedir(),'.local','share','itsends-companion');
const parse=v=>{const m=VERSION_RE.exec(String(v||''));return m?m.slice(1).map(Number):null;};
function newer(a,b){const x=parse(a),y=parse(b);if(!x||!y)return false;for(let i=0;i<3;i++){if(x[i]!==y[i])return x[i]>y[i];}return false;}
const run=(cmd,args)=>new Promise((resolve,reject)=>execFile(cmd,args,{maxBuffer:8*1024*1024,timeout:120000},(err,stdout)=>err?reject(err):resolve(String(stdout))));

/** Checks npm's answer for the latest version; returns {version, archiveUrl, sha512} or throws. */
function checkManifest(m){
  if(!m||typeof m!=='object')throw Error('The release notice could not be read.');
  if(m.name!==NAME)throw Error('The release notice is for a different package.');
  if(!parse(m.version))throw Error('The release notice has no usable version.');
  if(m.deprecated)throw Error('The newest version was withdrawn.');
  const archiveUrl=REGISTRY+'/'+NAME+'/-/'+NAME+'-'+m.version+'.tgz';
  if(m.dist?.tarball!==archiveUrl)throw Error('The release archive is not at its npm address.');
  const sha512=/(?:^|\s)sha512-([A-Za-z0-9+/]{86}==)(?:\s|$)/.exec(String(m.dist?.integrity||''))?.[1];
  if(!sha512)throw Error('The release notice has no SHA-512.');
  return {version:m.version,archiveUrl,sha512};
}

/** Every archive entry must be a plain file or folder inside package/. tar -tv lines start with the entry type. */
function checkListing(names,verbose){
  if(!names.length)throw Error('The archive is empty.');
  for(const n of names){
    const p=n.replace(/\/$/,'');
    if(!(p==='package'||p.startsWith('package/'))||p.split('/').includes('..')||path.isAbsolute(p))throw Error('The archive holds a file outside the package folder: '+n.slice(0,120));
  }
  for(const line of verbose){const t=line.trim()[0];if(t&&t!=='-'&&t!=='d')throw Error('The archive holds a link or special file; it was not installed.');}
}

async function fetchBytes(fetchImpl,url,limit){
  const res=await fetchImpl(url,{redirect:'error',headers:{'cache-control':'no-cache'}});
  if(!res.ok)throw Error('Download failed with HTTP '+res.status+'.');
  const declared=Number(res.headers?.get?.('content-length')||0);
  if(declared>limit)throw Error('The download is larger than expected.');
  const buf=Buffer.from(await res.arrayBuffer());
  if(buf.length>limit)throw Error('The download is larger than expected.');
  return buf;
}

async function pointCurrent(root,target){
  const current=path.join(root,'current');
  let before=null;
  try{const st=await fsp.lstat(current);
    if(st.isSymbolicLink())before=await fsp.readlink(current);
    else if(st.isDirectory()){ // an older hand-made copy: keep it as previous-<version>
      let v='unknown';try{v=JSON.parse(await fsp.readFile(path.join(current,'package.json'),'utf8')).version||v;}catch{}
      let keep=path.join(root,'previous-'+v),i=1;while(fs.existsSync(keep))keep=path.join(root,'previous-'+v+'-'+(i++));
      await fsp.rename(current,keep);before=keep;
    }
  }catch(e){if(e.code!=='ENOENT')throw e;}
  const tmp=path.join(root,'.current-'+process.pid+'-'+Date.now());
  await fsp.symlink(target,tmp,process.platform==='win32'?'junction':'dir');
  await fsp.rename(tmp,current);
  return {current,previous:before};
}

async function prune(root,keepVersion){
  const dir=path.join(root,'versions');let names=[];
  try{names=(await fsp.readdir(dir)).filter(n=>parse(n));}catch{return [];}
  names.sort((a,b)=>newer(a,b)?-1:newer(b,a)?1:0);
  const gone=names.slice(KEEP).filter(n=>n!==keepVersion);
  for(const n of gone)await fsp.rm(path.join(dir,n),{recursive:true,force:true});
  return gone;
}

/**
 * update_companion. input {checkOnly?:boolean}. deps {fetch, version (running), runningDir, root, tar}.
 * Returns {status: 'up_to_date'|'update_available'|'installed', running, published, …}.
 */
async function update(input={},deps={}){
  const fetchImpl=deps.fetch||globalThis.fetch;
  const running=deps.version, root=deps.root||home(), runningDir=deps.runningDir||__dirname, tar=deps.tar||'tar';
  let manifest;
  try{manifest=checkManifest(JSON.parse((await fetchBytes(fetchImpl,MANIFEST,256*1024)).toString('utf8')));}
  catch(e){return {status:'unknown',running,error:'The published version could not be checked: '+e.message,next:'Try again later. Nothing was changed.'};}
  const base={running,published:manifest.version,source:MANIFEST};
  if(!newer(manifest.version,running))return {...base,status:'up_to_date'};
  if(input.checkOnly===true)return {...base,status:'update_available',next:'Call update_companion without checkOnly to install it, then ask the person to restart or reconnect the itsends MCP server.'};

  await fsp.mkdir(path.join(root,'versions'),{recursive:true});
  const dest=path.join(root,'versions',manifest.version);
  let reused=false;
  try{const pkg=JSON.parse(await fsp.readFile(path.join(dest,'package.json'),'utf8'));reused=NAMES.has(pkg.name)&&pkg.version===manifest.version;}catch{}
  if(!reused){
    const work=await fsp.mkdtemp(path.join(root,'.download-'));
    try{
      const bytes=await fetchBytes(fetchImpl,manifest.archiveUrl,MAX_BYTES);
      const got=crypto.createHash('sha512').update(bytes).digest('base64');
      if(got!==manifest.sha512)throw Error('The archive does not match the published SHA-512. Nothing was installed.');
      const file=path.join(work,'companion.tgz');await fsp.writeFile(file,bytes);
      const names=(await run(tar,['-tzf',file])).split('\n').filter(Boolean);
      const verbose=(await run(tar,['-tvzf',file])).split('\n').filter(Boolean);
      checkListing(names,verbose);
      const unpack=path.join(work,'unpack');await fsp.mkdir(unpack);
      await run(tar,['-xzf',file,'-C',unpack]);
      const pkgDir=path.join(unpack,'package');
      const pkg=JSON.parse(await fsp.readFile(path.join(pkgDir,'package.json'),'utf8'));
      if(pkg.name!==NAME||pkg.version!==manifest.version)throw Error('The unpacked package is not the published version. Nothing was installed.');
      if(!fs.existsSync(path.join(pkgDir,'index.cjs')))throw Error('The unpacked package has no index.cjs. Nothing was installed.');
      await fsp.rm(dest,{recursive:true,force:true});
      await fsp.rename(pkgDir,dest);
    }finally{await fsp.rm(work,{recursive:true,force:true});}
  }
  const switched=await pointCurrent(root,dest);
  const removed=await prune(root,manifest.version);
  const entry=path.join(switched.current,'index.cjs');
  // Is the MCP host already launching <home>/current? Then a restart is all it needs.
  const real=p=>{try{return fs.realpathSync(p);}catch{return p;}};
  const managed=path.resolve(runningDir)===path.resolve(switched.current)||real(runningDir)===real(path.join(root,'versions',String(running)))||path.dirname(path.resolve(runningDir))===path.resolve(path.join(root,'versions'));
  return {...base,status:'installed',installedAt:dest,current:switched.current,previous:switched.previous,removedOldVersions:removed,
    restartNeeded:true,
    next:managed
      ?'Installed. Ask the person to restart the itsends MCP server (Claude Code: /mcp → itsends → Reconnect; Claude or Codex desktop: quit and reopen). The new version starts then.'
      :'Installed, but this MCP host launches the companion from another folder ('+runningDir+'). Point it once at '+entry+' (run: node '+JSON.stringify(entry)+' setup-recipes for the exact command), then restart it. From then on updates only need a restart.',
    goBack:'To go back, point '+switched.current+' at the previous folder or reinstall the older archive.'};
}

const tools=tool=>[tool('update_companion','Keep the itsends companion current. checkOnly:true compares the running version with the newest one on npm (npmjs.com/package/itsends). Without it, a newer version is downloaded from npm, checked against its SHA-512, unpacked into ~/.local/share/itsends-companion/versions/<version> and made current; the old copy is kept. Runs no scripts, touches no profiles or keys. The person then restarts the MCP server. Call at session start.',{checkOnly:{type:'boolean',description:'true only checks and reports; nothing is downloaded.'}},[])];

module.exports={tools,home,pointCurrent,update,checkManifest,checkListing,newer,MANIFEST,NAME,NAMES};
