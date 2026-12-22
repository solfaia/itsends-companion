'use strict';
// Companion host check (round 19, 8 Dec 2026; docs/COMPANION_SELF_UPDATE.md "Host check").
// Finds apps on this computer that would start an outdated itsends connector, and repairs what is safe to repair.
//
// Why: on 8 Dec the Claude desktop app still launched an old global connector (0.53, ~/.solfaia-content-machine, a
// revoked key) while Claude Code used the current companion. Every recording tool answered "connector_unauthorized".
//
// What it does, each time the MCP server starts (at most once a day) and on demand (check_companion_setup):
// 1. Reads the MCP settings of the apps on this computer: Claude Desktop (claude_desktop_config.json) and Claude Code
//    (~/.claude.json, global and per project). Codex (~/.codex/config.toml) is read and reported, never written.
// 2. Finds entries that launch an itsends connector: args hold "mcp" and an index.cjs from the companion
//    or the old @solfaia/content-machine-connector (or a path that no longer exists but clearly was one).
// 3. An entry is stale when it doesn't launch <home>/current/index.cjs (the copy self-update keeps current).
// 4. It repairs a stale entry only when it is safe: <home>/current is a real companion, the entry's
//    profile already has a saved sign-in in ~/.itsends, and the settings file is valid JSON. The repair changes only
//    that entry's command and script path (profile and env stay), keeps a backup next to the file, writes atomically
//    and keeps the file private (0600). Anything else is reported with the one command that fixes it.
// It never reads, prints or moves keys, and never touches entries that are not an itsends connector.
//
// What is running (17 Dec 2026, companion 0.86.0): a repaired settings file is not a restarted app. The desktop app kept
// the old connector it had started on 7 Dec until it was restarted on 16 Dec, and lent it to every Claude Code session
// it runs under the same name. So the tools the old connector also knows (formats, projects, status, meetings) answered
// connector_unauthorized, while newer tools (the Kitchen) reached the current companion and worked. This check still
// said "All apps launch the current companion". Now it also lists the itsends connectors that are running (ps, this
// user's processes, nothing on Windows) and reports one that runs an old connector, or that started before the last update. It
// names the app that started it and how to restart it. It never stops a process and reports only the script path, pid
// and start time, never a whole command line.
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {execFileSync}=require('node:child_process');

// The companion is `itsends` on npm and `@solfaia/itsends-companion` when it came from itsends.app: the same code.
const COMPANION=require('./self-update.cjs').NAMES;
const OURS=new Set([...COMPANION,'@solfaia/content-machine-connector']);
const OUR_PATH=/itsends-companion|content-machine-connector|node_modules[\\/]itsends[\\/]/;
const DAY=24*60*60*1000;

function companionHome(env=process.env,home=os.homedir()){return env.ITSENDS_COMPANION_HOME||path.join(home,'.local','share','itsends-companion');}

function hostFiles(home=os.homedir()){
  return [
    {host:'Claude Desktop',file:path.join(home,'Library','Application Support','Claude','claude_desktop_config.json'),kind:'json'},
    {host:'Claude Code',file:path.join(home,'.claude.json'),kind:'json'},
    {host:'Codex',file:path.join(home,'.codex','config.toml'),kind:'toml'}
  ];
}

function readJson(file){try{return JSON.parse(fs.readFileSync(file,'utf8'));}catch(error){if(error.code==='ENOENT')return undefined;return null;}}
function packageNameFor(script){
  try{return JSON.parse(fs.readFileSync(path.join(path.dirname(script),'package.json'),'utf8')).name||'';}catch{return '';}
}

/** Is this MCP entry an itsends connector? Returns {script, profile} or null. */
function ourEntry(entry){
  const args=Array.isArray(entry?.args)?entry.args.map(String):[];
  if(!args.includes('mcp'))return null;
  const script=args.find(a=>/index\.cjs$/.test(a));
  if(!script)return null;
  const name=packageNameFor(script);
  const looksOurs=OURS.has(name)||(!name&&OUR_PATH.test(script));
  if(!looksOurs)return null;
  const at=args.indexOf('--profile');
  return {script,profile:at>=0&&args[at+1]?String(args[at+1]):'default'};
}

/** All itsends entries in one parsed JSON settings object, with a JSON path for each. */
function entriesIn(config){
  const found=[];
  const scan=(servers,where)=>{if(!servers||typeof servers!=='object')return;for(const [name,entry] of Object.entries(servers)){const ours=ourEntry(entry);if(ours)found.push({name,where,entry,...ours});}};
  scan(config?.mcpServers,['mcpServers']);
  for(const [project,value] of Object.entries(config?.projects||{}))scan(value?.mcpServers,['projects',project,'mcpServers']);
  return found;
}

function profileSaved(profile,home=os.homedir()){
  const dir=path.join(home,'.itsends');
  return fs.existsSync(path.join(dir,profile==='default'?'config.json':`config.${profile}.json`));
}

function currentCompanion(env,home){
  const root=companionHome(env,home),script=path.join(root,'current','index.cjs');
  return {script,ok:fs.existsSync(script)&&COMPANION.has(packageNameFor(script))};
}

/** This user's processes as `ps` prints them (pid, ppid, start time, command). Empty where there is no ps (Windows). */
function listProcesses(){
  if(process.platform==='win32'||typeof process.getuid!=='function')return '';
  try{return execFileSync('ps',['-U',String(process.getuid()),'-ww','-o','pid=,ppid=,lstart=,command='],{encoding:'utf8',timeout:5000,maxBuffer:32*1024*1024,stdio:['ignore','pipe','ignore']});}catch{return '';}
}

function parseProcesses(text){
  const rows=[];
  for(const line of String(text||'').split('\n')){
    const m=line.match(/^\s*(\d+)\s+(\d+)\s+(\w{3}\s+\w{3}\s+\d{1,2}\s+\d{1,2}:\d{2}:\d{2}\s+\d{4})\s+(.+)$/);
    if(!m)continue;
    const startedAt=Date.parse(m[3].replace(/\s+/g,' '));
    rows.push({pid:Number(m[1]),ppid:Number(m[2]),startedAt:Number.isFinite(startedAt)?startedAt:null,command:m[4].trim()});
  }
  return rows;
}

/** The script of a node process running "<index.cjs> mcp", or null. Wrappers that launch node are skipped. */
function connectorScript(command){
  const tokens=String(command).split(/\s+/);
  if(!/(^|[\\/])node(\d+(\.\d+)*)?(\.exe)?$/i.test(tokens[0]||''))return null;
  const at=tokens.indexOf('mcp');
  if(at<2||!/index\.cjs$/.test(tokens[at-1]))return null;
  let start=at-1;while(start>1&&!/^(\/|[A-Za-z]:\\)/.test(tokens[start]))start--; // a path with spaces spans tokens
  return tokens.slice(start,at).join(' ');
}

const APPS=[
  ['Claude Desktop',/\/Claude\.app\/Contents\/MacOS\/Claude(\s|$)/],
  ['Claude Code',/\/MacOS\/claude(\s|$)|claude-code|(^|\/)claude(\s|$)/],
  ['Codex',/(^|\/)codex(\s|$)|\/Codex\.app\//]
];
const RESTART={
  'Claude Desktop':'Quit Claude completely (Cmd+Q, not only the window) and open it again. Claude Code sessions in the desktop app use its servers too.',
  'Claude Code':'In that Claude Code session: /mcp → Reconnect, or start a new session.',
  'Codex':'Quit Codex and open it again.'
};
function appFor(row,byPid){
  for(let p=byPid.get(row.ppid),hops=0;p&&hops<8;p=byPid.get(p.ppid),hops++){
    for(const [name,pattern] of APPS)if(pattern.test(p.command))return name;
  }
  return 'An app';
}
function realpath(file){try{return fs.realpathSync(file);}catch{return file;}}
function versionFor(script){try{return JSON.parse(fs.readFileSync(path.join(path.dirname(script),'package.json'),'utf8')).version||'';}catch{return '';}}
function day(ms){return new Date(ms).toISOString().slice(0,16).replace('T',' ')+' UTC';}

/**
 * Running itsends connectors that are not the current companion: an old connector or a fixed copy, or one started
 * through <home>/current before the last update (it still runs the version from before). One finding per app and script.
 */
function runningFindings({processes,current}){
  const rows=parseProcesses(processes),byPid=new Map(rows.map(r=>[r.pid,r]));
  const currentDir=path.dirname(current.script),currentReal=realpath(current.script);
  let updatedAt=null;try{const link=fs.lstatSync(currentDir);if(link.isSymbolicLink())updatedAt=link.mtimeMs;}catch{}
  const groups=new Map();
  for(const row of rows){
    const script=connectorScript(row.command);
    if(!script||!ourEntry({args:[script,'mcp']}))continue;
    const isCurrent=script===current.script||realpath(script)===currentReal;
    let kind;
    if(!isCurrent)kind=COMPANION.has(packageNameFor(script))?'copy':'old';
    else if(updatedAt&&row.startedAt&&row.startedAt+1000<updatedAt)kind='before_update';
    else continue;
    const app=appFor(row,byPid),key=app+'\n'+kind+'\n'+script;
    const group=groups.get(key)||{app,kind,script,pids:[],startedAt:row.startedAt};
    group.pids.push(row.pid);if(row.startedAt&&(!group.startedAt||row.startedAt<group.startedAt))group.startedAt=row.startedAt;
    groups.set(key,group);
  }
  return [...groups.values()].map(g=>{
    const version=versionFor(g.script),since=g.startedAt?' since '+day(g.startedAt):'';
    const what=g.kind==='old'?'the old connector '+(version?version+' ':'')+'('+g.script+')':g.kind==='copy'?'a fixed companion copy '+(version?version+' ':'')+'('+g.script+')':'the companion from before the update on '+day(updatedAt);
    const effect=g.kind==='old'?' Its tools answer with that connector and its own sign-in, which itsends may refuse (connector_unauthorized), even though the settings are right.':' Its tools are the older version until it restarts.';
    return {host:g.app,file:null,name:'running',status:'running_stale',detail:g.app+' is still running '+what+since+(g.pids.length>1?' ('+g.pids.length+' processes)':'')+'.'+effect,
      fix:RESTART[g.app]||'Restart the app that started process '+g.pids[0]+'.',pids:g.pids.slice(0,5)};
  });
}

/**
 * Checks (and with fix:true repairs) the apps' MCP settings.
 * Returns {checkedAt, current, findings:[{host, file, name, status, detail, fix?}], repaired, restart}.
 * processes: the `ps` text to read (tests pass their own); by default the live process list.
 */
function check({fix=false,home=os.homedir(),env=process.env,node=process.execPath,now=new Date(),processes}={}){
  const current=currentCompanion(env,home);
  const findings=[];let repaired=0;const restart=new Set();
  for(const target of hostFiles(home)){
    if(target.kind==='toml'){
      let text='';try{text=fs.readFileSync(target.file,'utf8');}catch{continue;}
      for(const match of text.matchAll(/"([^"\n]*(?:itsends-companion|content-machine-connector|node_modules[\\/]+itsends[\\/])[^"\n]*index\.cjs)"/g)){
        const script=match[1];if(script===current.script)continue;
        findings.push({host:target.host,file:target.file,name:'itsends',status:'stale',detail:'Codex launches '+script+'.',fix:'Point Codex at '+current.script+' (itsends setup-recipes prints the exact entry).'});
      }
      continue;
    }
    let readAt=0;try{readAt=fs.statSync(target.file).mtimeMs;}catch{}
    const config=readJson(target.file);
    if(config===undefined)continue;
    if(config===null){findings.push({host:target.host,file:target.file,name:'',status:'unreadable',detail:'The settings file is not valid JSON, so it was left alone.'});continue;}
    let changed=false;
    for(const item of entriesIn(config)){
      const label={host:target.host,file:target.file,name:item.name};
      if(item.script===current.script){findings.push({...label,status:'ok',detail:'Launches the current companion.'});continue;}
      const why=!fs.existsSync(item.script)?'launches a connector that is no longer installed ('+item.script+')':COMPANION.has(packageNameFor(item.script))?'launches a fixed companion copy ('+item.script+') that self-update cannot move forward':'launches the old connector ('+item.script+')';
      if(!current.ok){findings.push({...label,status:'stale',detail:target.host+' '+why+'.',fix:'Install the companion first: npx itsends setup.'});continue;}
      if(!profileSaved(item.profile,home)){findings.push({...label,status:'stale',detail:target.host+' '+why+', and profile "'+item.profile+'" has no saved sign-in yet.',fix:'Run: node '+JSON.stringify(current.script)+' setup --profile '+item.profile+' (it asks for the key privately), then this check repairs the entry.'});continue;}
      if(!fix){findings.push({...label,status:'stale',detail:target.host+' '+why+'.',fix:'Run check_companion_setup with fix:true, or itsends host-check --fix.'});continue;}
      // Repair: only the launch command and script path change; profile, env and every other key stay.
      const servers=item.where.reduce((o,k)=>o[k],config);
      const args=item.entry.args.map(String).map(a=>a===item.script?current.script:a);
      servers[item.name]={...item.entry,command:node,args};
      changed=true;repaired++;restart.add(target.host);
      findings.push({...label,status:'repaired',detail:target.host+' '+why+'. It now launches '+current.script+'.'});
    }
    if(changed){
      // Claude Code rewrites ~/.claude.json while it runs: if the file moved since we read it, leave it for next time.
      let mtime=0;try{mtime=fs.statSync(target.file).mtimeMs;}catch{}
      if(mtime!==readAt){for(const f of findings)if(f.file===target.file&&f.status==='repaired'){f.status='stale';f.detail+=' (not written: the app was saving this file; the next check repairs it)';repaired--;}restart.delete(target.host);continue;}
      const stamp=now.toISOString().replace(/[-:]/g,'').replace(/\..*$/,'');
      const backup=target.file+'.itsends-backup-'+stamp;
      fs.copyFileSync(target.file,backup);try{fs.chmodSync(backup,0o600);}catch{}
      const temp=target.file+'.tmp-'+process.pid;
      fs.writeFileSync(temp,JSON.stringify(config,null,2)+'\n',{mode:0o600});
      fs.renameSync(temp,target.file);try{fs.chmodSync(target.file,0o600);}catch{}
      for(const f of findings)if(f.file===target.file&&f.status==='repaired')f.backup=backup;
    }
  }
  const repairedHosts=[...restart];
  const running=current.ok?runningFindings({processes:processes===undefined?listProcesses():processes,current}):[];
  findings.push(...running);
  const runningHosts=[...new Set(running.map(f=>f.host))];
  for(const host of runningHosts)if(host!=='An app')restart.add(host);
  const next=[
    repairedHosts.length?'Repaired. Restart '+repairedHosts.join(' and ')+' so the new settings load (Claude Desktop: quit and reopen; Claude Code: /mcp → Reconnect).':'',
    running.length?'Still running an older connector: '+runningHosts.join(' and ')+'. Restart '+(runningHosts.length>1?'them':'it')+' (see each fix line); until then those tools may fail even though the settings are right.':''
  ].filter(Boolean).join(' ');
  return {checkedAt:now.toISOString(),current:current.ok?current.script:null,findings,repaired,
    restart:[...restart],
    next:next||(findings.some(f=>f.status!=='ok')?'Something needs a person: see each fix line.':'All apps launch the current companion.')};
}

/** At most once a day, from the MCP server's start. Never throws; writes nothing to stdout. */
function dailyCheck({home=os.homedir(),env=process.env,now=Date.now(),node=process.execPath,processes}={}){
  const stampFile=path.join(companionHome(env,home),'host-check.json');
  try{const last=readJson(stampFile);if(last&&now-Date.parse(last.checkedAt)<DAY)return last;}catch{}
  try{
    const result=check({fix:true,home,env,node,now:new Date(now),processes});
    try{fs.mkdirSync(path.dirname(stampFile),{recursive:true,mode:0o700});fs.writeFileSync(stampFile,JSON.stringify(result,null,2)+'\n',{mode:0o600});}catch{}
    return result;
  }catch(error){return {checkedAt:new Date(now).toISOString(),error:String(error?.message||error),findings:[],repaired:0,restart:[]};}
}

const tools=tool=>[tool('check_companion_setup','Check that every app on this computer (Claude Desktop, Claude Code, Codex) launches the current itsends companion, and with fix:true repair stale entries safely: only itsends entries, only when the profile already has a saved sign-in, with a backup and no key ever read. Also finds an app that is still running an old connector or one from before the last update (the settings can be right while the running app is not) and says how to restart it; it never stops anything. Also runs once a day by itself. Reports what to restart. localTranscription says what is installed (Whisper, the itsends Luxembourgish model) and stillToDownload lists sizes; tell the person the size, then installTranscription:true starts the download in the background (audio is always transcribed on this computer).',{fix:{type:'boolean'},installTranscription:{type:'boolean'}})];

module.exports={check,dailyCheck,tools,ourEntry,entriesIn,companionHome,runningFindings,parseProcesses,connectorScript};
