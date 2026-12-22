'use strict';
const fs=require('fs'),path=require('path'),crypto=require('crypto');
const digest=v=>crypto.createHash('sha256').update(JSON.stringify(v)).digest('hex');
function identity(spec){return digest({idea:spec.seriesIdeaId||spec.feature?.name||spec.feature,brand:spec.brand?.name});}
function history(root){try{return JSON.parse(fs.readFileSync(path.join(root,'series.json'),'utf8'));}catch{return [];}}
function plan(root,spec){const rows=history(root),filmId=spec?identity(spec):null,old=rows.find(r=>r.filmId===filmId);if(old)return old;const index=rows.length,problem=index%3===2?'her':'him',fix=problem==='him'?'her':'him';const patterns=[[fix,problem,fix],[problem,fix,fix],[fix,fix,problem],[problem,problem,fix]];return {filmId,index,opener:index%2?'her':'him',roles:{problem,fix},ctaSpeakers:patterns[index%4],music:{style:['warm-pop','lofi','bright-house','chill-pluck','cinematic'][index%5],prog:['I-vi-IV-V','vi-IV-I-V','I-V-vi-IV','IV-I-V-vi','I-IV-vi-V'][index%5],key:index%7-3}};}
function locked(root,fn){
 fs.mkdirSync(root,{recursive:true,mode:0o700});const lock=path.join(root,'series.lock');let held=false;
 for(let attempt=0;attempt<40;attempt++){try{fs.mkdirSync(lock,{mode:0o700});held=true;break;}catch(e){if(e.code!=='EEXIST')throw e;if(Date.now()-fs.statSync(lock).mtimeMs>30000){try{fs.rmdirSync(lock);}catch{}}else Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,50);}}
 if(!held)throw Error('Series history is busy; preserve the current plan.');
 try{return fn();}finally{fs.rmdirSync(lock);}
}
function write(root,rows){const file=path.join(root,'series.json'),tmp=file+'.'+process.pid+'.tmp';fs.writeFileSync(tmp,JSON.stringify(rows),{mode:0o600});fs.renameSync(tmp,file);}
function reserve(root,spec,preference){return locked(root,()=>{const rows=history(root),value=plan(root,spec);const prefHash=digest(preference||{mode:'rotation'}),old=value.hookSelection,explicit=Object.hasOwn(spec,'hook')&&JSON.stringify(spec.hook)!==JSON.stringify(old?.hook);if(!old||value.hookPreferenceHash!==prefHash||explicit){const effective={...spec};if(old&&!explicit&&old.mode!=='override')delete effective.hook;value.hookSelection=require('./motion-hooks.cjs').choose(effective,rows.filter(r=>r.filmId!==value.filmId),preference);value.hookPreferenceHash=prefHash;}const index=rows.findIndex(r=>r.filmId===value.filmId);if(index<0)rows.push({...value,state:'planned'});else rows[index]={...rows[index],...value};write(root,rows);return value;});}
function record(root,value){if(!value?.filmId)return;return locked(root,()=>{const rows=history(root),index=rows.findIndex(r=>r.filmId===value.filmId);if(index<0)rows.push({...value,state:'completed'});else rows[index]={...rows[index],...value,state:'completed'};write(root,rows);});}
module.exports={plan,record,reserve,identity};
