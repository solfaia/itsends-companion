'use strict';
// One heavy job at a time, and no lock left behind by a computer that was paused, rebuilt or switched off
// (21 Dec 2026). A lock names its process and the machine start it belongs to. When either is gone the lock is stale
// and the next run takes over, so an interrupted cloud session never needs a file deleted by hand.
const fs=require('node:fs'),os=require('node:os');
function machineStart(){try{return fs.readFileSync('/proc/sys/kernel/random/boot_id','utf8').trim();}catch{return String(Math.round((Date.now()/1000-os.uptime())/60));}}
function owner(file){try{return JSON.parse(fs.readFileSync(file,'utf8'));}catch{return null;}}
// Linux says more than "this number exists": a killed job can stay listed as finished ("defunct") for as long as the
// computer runs, because many cloud containers never clear it away, and a number can be given to another program later.
function processInfo(pid,read=file=>fs.readFileSync(file,'utf8')){
 try{const text=read('/proc/'+pid+'/stat'),fields=text.slice(text.lastIndexOf(')')+2).split(' ');return {state:fields[0],started:fields[19]||null};}catch{return null;}
}
function alive(lock,machine=machineStart(),{platform=process.platform,info=processInfo}={}){
 if(!lock||!Number.isInteger(lock.pid)||lock.pid<1)return false;
 // Minutes since start can differ by one between two readings on systems without a boot id.
 const same=lock.machine===machine||/^\d+$/.test(String(lock.machine))&&/^\d+$/.test(machine)&&Math.abs(lock.machine-machine)<=2;
 if(!same)return false;
 if(platform==='linux'){const now=info(lock.pid);return Boolean(now)&&!['Z','X','x'].includes(now.state)&&(!lock.started||lock.started===now.started);}
 try{process.kill(lock.pid,0);return true;}catch(error){return error.code==='EPERM';}
}
function tryAcquire(file){
 for(let attempt=0;attempt<2;attempt++){
  try{const handle=fs.openSync(file,'wx',0o600);fs.writeSync(handle,JSON.stringify({pid:process.pid,machine:machineStart(),started:processInfo(process.pid)?.started||undefined,at:new Date().toISOString()}));fs.closeSync(handle);
   return {release(){const now=owner(file);if(now?.pid===process.pid)fs.rmSync(file,{force:true});}};
  }catch(error){if(error.code!=='EEXIST')throw error;}
  // An empty or unreadable lock may be one being written this instant: only its age makes it stale.
  const held=owner(file);let age=0;try{age=Date.now()-fs.statSync(file).mtimeMs;}catch{continue;}
  if(held?alive(held):age<5000)return null;
  // Move the stale lock away first and look again, so two runs starting together can never both take it.
  const aside=file+'.stale-'+process.pid;try{fs.renameSync(file,aside);}catch{continue;}
  const moved=owner(aside);if(moved&&alive(moved)){try{fs.linkSync(aside,file);}catch{}fs.rmSync(aside,{force:true});return null;}
  fs.rmSync(aside,{force:true});
 }
 return null;
}
async function acquire(file,{onWait=()=>{},everyMs=2000,timeoutMs=2*60*60*1000}={}){
 const until=Date.now()+timeoutMs;let told=false;
 for(;;){const lock=tryAcquire(file);if(lock)return lock;if(!told){told=true;onWait(owner(file));}
  if(Date.now()>until)throw Error('Another clip job has been running for a long time. Wait for it to finish, then try again.');
  await new Promise(resolve=>setTimeout(resolve,everyMs));}
}
/** Is a run holding this lock right now? */
const held=file=>alive(owner(file));
module.exports={tryAcquire,held,acquire,alive,processInfo};
