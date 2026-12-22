'use strict';
const fs=require('node:fs/promises');
const path=require('node:path');
const {createHash}=require('node:crypto');
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const media={'.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.gif':'image/gif','.avif':'image/avif'};
const id=/^[A-Za-z0-9_-]{1,100}$/;
const slug=value=>String(value).normalize('NFKC').trim().toLowerCase().replace(/\s+/g,'-');
const selectionKey=use=>JSON.stringify([use.subjectId,slug(use.purpose),use.variant?slug(use.variant):null]);

async function previewReferenceImport({root,manifest,exclude=[]}){
 if(!path.isAbsolute(root)||!path.isAbsolute(manifest))throw Error('Choose an absolute root and manifest file.');
 const folder=await fs.realpath(root);
 if((await fs.stat(manifest)).size>256*1024)throw Error('Reference manifest exceeds 256 KiB.');
 const input=JSON.parse(await fs.readFile(manifest,'utf8'));
 if(!/^[A-Za-z0-9_-]{1,100}$/.test(input.projectId)||!Array.isArray(input.files)||!input.files.length||input.files.length>100)throw Error('Invalid reference manifest.');
 const categories=new Map(), selected=[], excluded=[], seen=new Set();
 for(const file of input.files){
  if(typeof file.path!=='string'||file.path.includes('\\')||file.path.split('/').some(part=>!part||part==='.'||part==='..')||path.isAbsolute(file.path)||seen.has(file.path))throw Error('Manifest contains a duplicate or invalid relative path.');
  seen.add(file.path);
  if(exclude.some(prefix=>file.path===prefix||file.path.startsWith(prefix+'/'))){excluded.push(file.path);continue;}
  const localPath=await fs.realpath(path.join(folder,file.path));
  const relative=path.relative(folder,localPath);
  if(relative.startsWith('..'+path.sep)||path.isAbsolute(relative))throw Error('Reference path escapes the selected root.');
  const mimeType=media[path.extname(file.path).toLowerCase()];
  const stat=await fs.stat(localPath);
  if(!mimeType||!stat.isFile()||stat.size>8*1024*1024||stat.size!==file.bytes)throw Error('Reference file type or size differs from the manifest.');
  const checksum=sha(await fs.readFile(localPath));
  if(checksum!==file.sha256)throw Error('Reference checksum differs from the manifest.');
  const segments=file.path.split('/').slice(0,-1);
  let parentId=null;
  for(let i=0;i<segments.length;i++){
   const folderKey=segments.slice(0,i+1).join('/');
   const id='cat_'+sha(folderKey.normalize('NFKC').toLowerCase()).slice(0,32);
   if(categories.has(id)&&categories.get(id).name!==segments[i])throw Error('Two selected folders normalize to the same name. Rename or exclude one before importing.');
   if(!categories.has(id))categories.set(id,{id,name:segments[i],parentId,description:''});
   parentId=id;
  }
  const categoryIds=[...new Set([...(file.categoryIds||[]),...(parentId?[parentId]:[])])];
  const reference={label:file.label||path.basename(file.path),title:file.title||file.label||path.basename(file.path),role:file.role||'inspiration',
   tags:file.tags||[],usageNote:file.usageNote||'',categoryIds,...(file.canonicalCharacterId?{canonicalCharacterId:file.canonicalCharacterId}:{})};
  const suggestions=file.suggestions??[];
  if(!Array.isArray(suggestions)||suggestions.length>20||suggestions.some(use=>!use||!id.test(use.subjectId||'')||
    typeof use.purpose!=='string'||!use.purpose.trim()||
    Object.keys(use).some(key=>!['subjectId','purpose','variant','priority'].includes(key)))){
   throw Error('Reference suggestions need an existing subject, purpose and optional variant or priority. Approval is reviewed in Itsends.');
  }
  selected.push({path:file.path,localPath,mimeType,sha256:checksum,bytes:stat.size,categoryPath:segments,reference,suggestions});
 }
 const plan={projectId:input.projectId,categories:[...categories.values()],files:selected,excluded};
 return {...plan,planId:sha(JSON.stringify({...plan,files:selected.map(({localPath,...file})=>file)}))};
}

async function compareReferenceImport(plan,services){
 const current=await services.project(plan.projectId);
 const categories=new Map((current.project.profile.referenceCategories || []).map(category=>[category.id,category]));
 const paths=new Map((current.project.profile.references||[]).map(reference=>[reference.assetId,reference]));
 const known=new Map((await services.references(plan.projectId)).filter(ref=>ref.sha256).map(ref=>[ref.sha256+':'+ref.contentType,ref]));
 const seen=new Map();
 const items=plan.files.map(file=>{
  const digest=file.sha256+':'+file.mimeType;
  const previous=seen.get(digest), match=known.get(digest);
  seen.set(digest,previous||file);
  const basis=match||previous?.reference;
  const differences=basis?['title','role','usageNote'].filter(key=>(basis[key]||'')!==(file.reference[key]||'')):[];
  return {path:file.path,sha256:file.sha256,assetId:match?.assetId??null,duplicateOf:previous?.path??null,
   categoryIds:file.reference.categoryIds,action:match?'reuse':previous?'same_file':'upload',metadataKept:differences,suggestions:file.suggestions};
 });
 return {planId:plan.planId,projectId:plan.projectId,projectRevision:current.project.revision,items,excluded:plan.excluded,
  folders:plan.categories.map(folder=>({id:folder.id,name:folder.name,parentId:folder.parentId,action:categories.has(folder.id)?'keep':'create',
   ...(categories.has(folder.id)?{currentName:categories.get(folder.id).name,currentParentId:categories.get(folder.id).parentId}: {})})),
  existingReferenceCount:paths.size};
}

async function commitReferenceImport(plan, services, options={}){
 const initial=await services.project(plan.projectId);
 const existing=new Set((initial.project.profile.referenceCategories||[]).map(category=>category.id));
 const newCategories=plan.categories.filter(category=>!existing.has(category.id));
 let revision=initial.project.revision;
 if(newCategories.length){
  const prelim=await services.categories(plan.projectId,{expectedRevision:revision,categories:newCategories,dryRun:true});
  if(prelim.revision!==revision)throw Error('Project changed during category preview.');
  revision=(await services.categories(plan.projectId,{expectedRevision:revision,categories:newCategories})).revision;
 }
 const receipts=[];
 for(const file of plan.files){
  let receipt;
  try{
   if(sha(await fs.readFile(file.localPath))!==file.sha256)throw Error('File changed after preview.');
   const uploaded=await services.upload({filePath:file.localPath,title:file.reference.title,kind:'knowledge_reference',contentType:file.mimeType,expectedSha256:file.sha256});
   if(uploaded.asset.sha256!==file.sha256)throw Error('Uploaded receipt checksum does not match the selected original.');
   const assetId=uploaded.asset.id;
   const latest=await services.project(plan.projectId);
   const linked=latest.project.profile.references?.find(ref=>ref.assetId===assetId);
   const reference=linked ? {categoryIds:[...new Set([...(linked.categoryIds||[]),...file.reference.categoryIds])]} : file.reference;
   const currentUses=new Set((linked?.uses||[]).map(selectionKey));
   const proposals=(file.suggestions || []).filter(use=>!currentUses.has(selectionKey(use)));
   const input={expectedRevision:latest.project.revision,reference,
    ...(proposals.length?{uses:{upsert:proposals.map(use=>({...use,approval:'suggested'}))}}:{})};
   if(options.dryRunLink)await services.link(plan.projectId,assetId,{...input,dryRun:true});
   const result=await services.link(plan.projectId,assetId,input);
   receipt={planId:plan.planId,path:file.path,assetId,sha256:file.sha256,uploaded:!uploaded.replayed,action:result.action,revision:result.revision};
  }catch(error){
   receipt={planId:plan.planId,path:file.path,sha256:file.sha256,error:error.data?.error||error.code||error.message};
   if(options.stopOnError){receipts.push(receipt);options.onReceipt?.(receipt);break;}
  }
  receipts.push(receipt);options.onReceipt?.(receipt);
 }
 return {projectId:plan.projectId,planId:plan.planId,receipts,excluded:plan.excluded};
}

module.exports={previewReferenceImport,compareReferenceImport,commitReferenceImport};
