'use strict';
// Downloads one Library file through its short-lived signed link (21 Dec 2026). The link itself is the permission, so
// no key is sent with it. A cut-off download carries on where it stopped; the file appears only when it is complete.
const fs=require('node:fs'),path=require('node:path'),https=require('node:https'),http=require('node:http');
const {pipeline}=require('node:stream/promises');
const {createHash}=require('node:crypto');
const proxy=require('./proxy.cjs');
const SPARE=300e6;
const local=host=>['localhost','127.0.0.1','::1','[::1]'].includes(host);
function open(url,headers){return new Promise((resolve,reject)=>{
 const request=(url.protocol==='https:'?https:http).get(url,{headers},resolve);
 request.setTimeout(60000,()=>request.destroy(Object.assign(Error('The download stalled.'),{code:'ETIMEDOUT'})));request.once('error',reject);
});}
function signedLink(asset,apiUrl){
 const url=new URL(asset.download_url),api=new URL(apiUrl);
 // The API answers on two names; both are ours. Anything else is refused.
 const ours=['api.itsends.app','api.content.solfaia.com',api.hostname].includes(url.hostname);
 if(!ours||url.pathname!=='/asset-download'||!(url.protocol==='https:'||url.protocol==='http:'&&local(url.hostname)))throw Error('The Library returned an unexpected download address.');
 return url;
}
async function download({asset,output,apiUrl,refresh,tries=5,waitMs=2000}){
 const size=Number(asset.size_bytes)||null,part=output+'.download-'+createHash('sha256').update(asset.id).digest('hex').slice(0,12);
 fs.mkdirSync(path.dirname(output),{recursive:true});
 const have=()=>{try{return fs.statSync(part).size;}catch{return 0;}};
 try{const s=fs.statfsSync(path.dirname(output));if(size&&s.bavail*s.bsize<size-have()+SPARE)throw Object.assign(Error('Not enough free space for this file ('+(size/1e9).toFixed(1)+' GB).'),{code:'ENOSPC'});}catch(error){if(error.code==='ENOSPC')throw error;}
 for(let attempt=1;;attempt++){
  const from=have();if(size&&from===size)break;
  try{
   const response=await open(signedLink(asset,apiUrl),from?{Range:'bytes='+from+'-'}:{});
   if(proxy.deniedBy(response.headers)){response.destroy();throw proxy.blockedError(new URL(asset.download_url).hostname);}
   if(![200,206].includes(response.statusCode)){response.destroy();throw Object.assign(Error('The Library could not send this file (HTTP '+response.statusCode+').'),{expired:response.statusCode===403});}
   await pipeline(response,fs.createWriteStream(part,{flags:from&&response.statusCode===206?'a':'w',mode:0o600}));
   if(!size||have()===size)break;
   if(have()>size){fs.rmSync(part,{force:true});throw Error('The file is larger than the Library says.');}
   throw Error('The download stopped early.');
  }catch(error){
   if(attempt>=tries||['HOST_BLOCKED','ENOSPC'].includes(error.code))throw error;
   await new Promise(resolve=>setTimeout(resolve,waitMs*attempt));if(error.expired&&refresh)asset=await refresh();
  }
 }
 const hash=createHash('sha256');for await(const chunk of fs.createReadStream(part))hash.update(chunk);
 fs.linkSync(part,output);fs.rmSync(part,{force:true}); // never replaces a file that appeared meanwhile
 return {file:output,title:asset.title,bytes:fs.statSync(output).size,sha256:hash.digest('hex')};
}
module.exports={download,signedLink};
