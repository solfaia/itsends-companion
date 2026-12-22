'use strict';
// A host's call track, an old guest-voice cache and a successful HTTP response
// are each insufficient to start an expiry clock. Verify a separate, durable file.
const fs=require('node:fs/promises');
const {constants}=require('node:fs');
const {createHash,randomUUID}=require('node:crypto');
const path=require('node:path');
const PART_BYTES=8*1024*1024;
const extensions={'video/mp4':'mp4','video/x-matroska':'mkv','video/webm':'webm','audio/mp4':'m4a','audio/ogg':'ogg','audio/webm':'webm'};
const enabled=()=>process.env.ITSENDS_GUEST_RETENTION_ENABLED==='true';

function tools(tool){
  const common={
    roomId:{type:'string',pattern:'^room_[a-f0-9-]{36}$'},
    recordingId:{type:'string',pattern:'^grec_[a-f0-9-]{36}$'},
    userConfirmed:{type:'boolean',const:true}
  };
  return [
    tool('save_guest_recording','Save the full guest original to the chosen host take folder. Ask first. Keep preserves the cloud file. Explain that expire_after_30_days permanently removes the cloud copy 30 days after verified saving unless they choose Keep in itsends. Confirm this exact choice, show the received date and keep action. Owner connector only.',
      {...common,directoryPath:{type:'string'},retention:{type:'string',enum:['keep','expire_after_30_days']}},
      [...Object.keys(common),'directoryPath','retention']),
    tool('keep_guest_recording','Keep in itsends. Cancel pending cloud removal for this guest original after explicit owner confirmation. The local file stays untouched.',
      common,Object.keys(common))
  ];
}

async function verifiedFolder(directory,recording,roomId){
  if(typeof directory!=='string'||!path.isAbsolute(directory)||!(await fs.lstat(directory)).isDirectory())
    throw Error('Choose an existing recording folder.');
  const root=await fs.realpath(directory);
  const manifest=path.join(root,'session.json');
  const st=await fs.lstat(manifest);
  if(!st.isFile()||st.size>32*1024*1024)throw Error('Choose a saved recording folder.');
  const m=JSON.parse(await fs.readFile(manifest,'utf8'));
  const name=path.basename(root),suffix='recording_'+recording.takeId;
  if((name!==suffix&&!name.endsWith(' · '+suffix))||m.takeId!==recording.takeId||m.sessionId!==recording.sessionId||
     !['stopped','interrupted'].includes(m.status)||m.delivery?.mode!=='interview'||
     (m.delivery.roomId&&m.delivery.roomId!==roomId)||!m.tracks?.some(t=>t.participantId===recording.participantId))
    throw Error('Choose the matching finished interview take.');
  const folder=path.join(root,'guest-originals');
  await fs.mkdir(folder,{recursive:true,mode:0o700});
  if(await fs.realpath(folder)!==folder)throw Error('Guest originals must stay in the recording folder.');
  return folder;
}

async function syncDirectory(folder){
  // Windows does not support opening a directory through fs.open.
  if(process.platform==='win32')return;
  const handle=await fs.open(folder,'r');
  try{await handle.sync();}finally{await handle.close();}
}

async function transfer(config,route,destination,expected,fetchFile) {
  const url=new URL(route,config.apiUrl);
  if(!config.apiKey||url.origin!==new URL(config.apiUrl).origin||url.protocol!=='https:')
    throw Error('Connect to your itsends workspace over HTTPS.');
  const response=await fetchFile(url,{redirect:'error',headers:{
    Authorization:'Bearer '+config.apiKey,'X-Itsends-Tool':'save_guest_recording'
  },signal:AbortSignal.timeout(3600000)});
  const length=response.headers.get('content-length');
  if(response.status!==200||!response.body||(length!==null&&Number(length)!==expected)){
    await response.body?.cancel();
    throw Error('Original unavailable. Check your workspace and guest upload.');
  }
  // Keeping the cloud copy does not issue a deletion receipt. Verify against
  // the actual stream even when the local file name was already present.
  const hash=createHash('sha256');
  const temp=destination&&destination+'.'+randomUUID()+'.part';
  const file=temp&&await fs.open(temp,'wx',0o600);
  try{
    try {
      let total=0;
      for await(const chunk of response.body) {
        total+=chunk.byteLength;
        if(total>expected)throw Error('Unexpected original size.');
        hash.update(chunk);
        if(file)await file.writeFile(chunk);
      }
      if(total!==expected)throw Error('Incomplete guest original.');
      if(file)await file.sync();
    } finally {if(file)await file.close();}
    // Never rename over a host file, even when two saves race.
    if(file)await fs.link(temp,destination);
    return hash.digest('hex');
  } finally {if(temp)await fs.unlink(temp).catch(()=>{});}
}

async function readback(file,size) {
  const handle=await fs.open(file,constants.O_RDONLY|(constants.O_NOFOLLOW||0));
  try{
    const original=await handle.stat();
    if(!original.isFile()||original.size!==size||original.nlink!==1)
      throw Error('This original is incomplete or linked. Move it aside before retrying.');
    const full=createHash('sha256'),digest=createHash('sha256'),buffer=Buffer.alloc(Math.min(size,PART_BYTES));
    for(let offset=0;offset<size;offset+=PART_BYTES){
      const length=Math.min(size-offset,PART_BYTES);
      let n=0;
      while(n<length) {
        const {bytesRead}=await handle.read(buffer,n,length-n,offset+n);
        if(!bytesRead) throw Error('The saved original changed.');
        n+=bytesRead;
      }
      full.update(buffer.subarray(0,length));
      digest.update(createHash('sha256').update(buffer.subarray(0,length)).digest());
    }
    const current=await fs.lstat(file);
    if(!current.isFile()||current.ino!==original.ino||current.dev!==original.dev||
       current.size!==size||current.mtimeMs!==original.mtimeMs||current.ctimeMs!==original.ctimeMs)
      throw Error('The saved original changed.');
    return {partTreeSha256:digest.digest('hex'),hash:full.digest('hex')};
  } finally {await handle.close();}
}

async function call(config,name,input,request,fetchFile=fetch) {
  if(!enabled())throw Error('Guest original management is unavailable.');
  const {roomId,recordingId,userConfirmed,retention,directoryPath}=input;
  if(userConfirmed!==true||typeof roomId!=='string'||typeof recordingId!=='string'||!/^room_[a-f0-9-]{36}$/.test(roomId)||!/^grec_[a-f0-9-]{36}$/.test(recordingId))
    throw Error('Confirm the exact guest recording with the owner first.');
  const list='/api/connector/studio/interview/rooms/'+roomId+'/guest-recordings',item=list+'/'+recordingId;
  const keep=()=>request(config,'POST',item+'/keep',{});
  if(name==='keep_guest_recording')return keep();
  if(!['keep','expire_after_30_days'].includes(retention))throw Error('Confirm how long to keep the cloud original.');
  const {guestRecordings}=await request(config,'GET',list);
  const recording=guestRecordings.find(r=>r.id===recordingId);
  if(!recording?.assetId||recording.status!=='complete'||!extensions[recording.contentType]||
     !Number.isSafeInteger(recording.sizeBytes)||recording.sizeBytes<1||recording.sizeBytes>1000*PART_BYTES||
     !recording.retention||(!recording.retention.canKeep&&recording.retention.state!=='kept'))
    throw Error('This upload has no verified original available. Use the existing asset download. No new timer started.');
  const folder=await verifiedFolder(directoryPath,recording,roomId);
  const file=path.join(folder,recordingId+'.'+extensions[recording.contentType]);
  const existing=await fs.lstat(file).catch(e=>{if(e.code!=='ENOENT')throw e;});
  if(existing&&!existing.isFile())throw Error('Refusing to overwrite an existing entry.');
  // A prior pending deletion must stop before a slow keep-and-download transfer.
  const kept=retention==='keep'?await keep():null;
  const downloaded=(!existing||kept)?await transfer(config,item+'/file',existing?null:file,recording.sizeBytes,fetchFile):null;
  await syncDirectory(folder);
  await syncDirectory(path.dirname(folder));
  const {partTreeSha256,hash}=await readback(file,recording.sizeBytes);
  if(downloaded&&hash!==downloaded)throw Error('The saved original differs from the cloud copy. Check your take folder.');
  const receipt=kept||await request(config,'POST',item+'/saved',{
    assetId:recording.assetId,sizeBytes:recording.sizeBytes,partTreeSha256,noticeAccepted:true
  });
  const result={recordingId,file,sizeBytes:recording.sizeBytes,retention:receipt.retention};
  if(receipt.retention.state==='scheduled'){
    result.notice='Local original verified '+receipt.retention.savedAt+'. Permanent cloud removal scheduled for '+receipt.retention.expiresAt+'. Choose Keep in itsends before then to cancel.';
    result.action={label:'Keep in itsends',tool:'keep_guest_recording',roomId,recordingId};
  }else result.notice='Kept in itsends. No automatic cloud removal.';
  return result;
}
module.exports={enabled,tools,call};
