'use strict';
// Thin clients use the same permission/revision contracts as the web workspace.
const webSha256=async text=>[...new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256',new TextEncoder().encode(text)))].map(b=>b.toString(16).padStart(2,'0')).join('');
const id={type:'string',pattern:'^[A-Za-z0-9_-]{1,100}$'};
const label=(maxLength)=>({type:'string',maxLength});
const revision={type:'integer',minimum:0};
const sourceIds={type:'array',items:id,maxItems:8,uniqueItems:true};
const recipeTools={
 get_research_recipe:{method:'GET',action:'',properties:{},description:'Read the exact project brief, saved source methods, actual check timestamps, recurring settings and available X research allowance.'},
 save_research_brief:{method:'PUT',action:'',properties:{expectedRevision:revision,brief:{type:'object',properties:{track:label(1000),audience:label(1000),criteria:label(1500)},required:['track','audience','criteria'],additionalProperties:false},feedIds:sourceIds},description:'Save or revise a research brief and selected source IDs. First save uses expectedRevision=0. Does not run research or change recurring settings.'},
 run_free_research:{method:'POST',action:'/run',properties:{requestId:id,feedIds:{...sourceIds,minItems:1}},description:'Run a bounded free pass over selected saved source IDs. The server reads supported RSS and reports other checks needing an agent. Never spends on X.'},
 record_research_source_check:{method:'POST',action:'/observation',properties:{requestId:id,sourceId:id,outcome:{type:'string',enum:['checked','failed']},notes:label(500)},description:'Report a source you actually read or attempted. Describe what you checked or why access failed. The receipt preserves the last successful check on failure.'},
 save_verified_research_story:{method:'POST',action:'/story',properties:{requestId:id,title:label(240),claim:label(1000),eventKey:label(200),eventStage:{type:'string',enum:['proposal','announcement','completed']},sourceUrl:label(2048),sourceTitle:label(240),storyId:id,expectedRevision:revision},optional:['sourceTitle','storyId','expectedRevision'],description:'Save one manually verified claim and its primary source as a draft story. Reuse the same event key for repeated coverage. Inspect the exact primary source before calling. For an existing story by ID, include its current revision.'}
};
const routes={
 ...Object.fromEntries(Object.entries(recipeTools).map(([name,recipe])=>[name,[recipe.method,'research-recipe','default']])),
 get_content_intelligence_capabilities:['GET','capabilities'],get_content_intelligence_settings:['GET','settings','default'],update_content_intelligence_settings:['PUT','settings','default'],get_intake_status:['GET','status'],
 list_source_feeds:['GET','feeds'],upsert_source_feed:['PUT','feeds'],archive_source_feed:['PATCH_STATUS','feeds','archived'],discover_source_episodes:['POST','feeds',null,'discover'],
 list_episodes:['GET','episodes'],get_episode:['GET','episodes'],upsert_episode:['PUT','episodes'],acquire_episode_transcript:['POST','transcripts',null,'acquire'],import_episode_transcript:['IMPORT','transcripts'],get_episode_transcript:['GET','transcripts'],search_episode_transcripts:['GET','transcripts'],
 update_episode_review_progress:['PUT','reviews'],save_episode_digest:['PUT','reviews'],get_episode_review:['GET','reviews'],
 list_stories:['GET','stories'],get_story:['GET','stories'],upsert_story:['PUT','stories'],merge_stories:['POST','stories',null,'merge'],
 attach_story_sources:['PATCH_RECORD','stories'],update_story_claims:['PATCH_RECORD','stories'],upsert_story_content_route:['PUT','routes'],list_story_content_routes:['GET','routes'],
 record_source_metrics:['APPEND_METRICS','sources'],update_source_verification:['PATCH_RECORD','sources'],save_source_record:['PUT','sources'],get_source_record:['GET','sources'],list_source_records:['GET','sources'],
 list_reaction_inbox:['LIST_INBOX','candidates'],list_reaction_candidates:['GET','candidates'],update_reaction_candidate:['PUT','candidates'],upsert_reaction_candidate:['PUT','candidates'],set_reaction_candidate_status:['PATCH_STATUS','candidates'],
 list_reaction_history:['HISTORY','runs'],list_reaction_runs:['GET','runs'],get_reaction_run:['GET','runs'],create_reaction_run:['PUT','runs'],
 get_current_reaction_run:['CURRENT_GET','current'],set_current_reaction_run:['CURRENT_SET','current'],
 add_reaction_run_items:['POST','runs',null,'add'],move_reaction_run_items:['POST','runs',null,'move'],reorder_reaction_run:['POST','runs',null,'reorder'],carry_forward_reaction_items:['POST','runs',null,'carry'],complete_reaction_run:['POST','runs',null,'complete'],archive_reaction_run:['POST','runs',null,'archive'],restore_reaction_run:['POST','runs',null,'restore'],prepare_reaction_run:['POST','runs',null,'prepare'],
 list_intake_jobs:['GET','jobs'],get_intake_job:['GET','jobs'],request_intake_job:['PUT','jobs'],claim_intake_job:['POST','jobs',null,'claim'],checkpoint_intake_job:['POST','jobs',null,'checkpoint'],finish_intake_job:['POST','jobs',null,'finish'],fail_intake_job:['POST','jobs',null,'fail'],cancel_intake_job:['POST','jobs',null,'cancel']
};
const descriptions={
 get_content_intelligence_capabilities:'Discover actual provider/import limits, permissions and costs before work. No provider calls.',
 import_episode_transcript:'Import original UTF-8 JSON/SRT/VTT text in data.rawText with episodeId, format, language, automatic, audioVerified, knownGaps and provenance.method. Prefer JSON with word timing when you have it: segments [{start,end,text,speaker?,words:[{word,start,end}]}] (Whisper word_timestamps and most aligners), so the transcript keeps the exact moment of every word (the same precision itsends uses for captions). Computes checksum/version ID. Preserves originals. Does not use private meeting permissions.',
 acquire_episode_transcript:'Report available import route when public captions cannot be acquired. Does not download media or enable paid ASR.',
 update_episode_review_progress:'Save exact reviewed/skipped ranges for one transcript version; skipped entries need reasons. Server computes remaining available coverage. New versions require new review records.',
 prepare_reaction_run:'Atomically materialize this exact draft run in Studio. Returns studioSessionId. No devices or recording are started. Prepared order is frozen; create another draft for changes.',
 complete_reaction_run:'Save per-item outcomes after review; untouched items remain. Existing immutable Studio receipts stay authoritative. Does not stop devices or publish.',
 discover_source_episodes:'Bounded free RSS discovery from allowlisted providers, or import entries[]. Persists discoveries and feed checkpoint atomically. RSS window does not establish full historical coverage.',
 request_intake_job:'Save explicitly requested bounded work. Does not activate a worker, schedule, paid provider or hosted model.',
 claim_intake_job:'Claim a 30–300 second actor-bound lease, with at most five attempts. No provider calls. Checkpoint or finish before expiry.',
 merge_stories:'Mark source story as mergedInto targetId after targetRevision check. Preserve source record, old evidence and references; follow the merge link.',
 set_current_reaction_run:'Save the explicit current-run pointer for one project/account. Does not select by title or update time.',
 move_reaction_run_items:'Atomically move only untouched items between unprepared draft runs. Requires both revisions; preserves item/candidate identity.',
 carry_forward_reaction_items:'Copy selected untouched appearances into a draft run without duplicating sources or deleting original history.',
 save_source_record:'Save free external research findings, dated engagement and verification observations. Unknown metrics are null. This is not a provider fetch.',
 upsert_reaction_candidate:'Save Inbox/Ready/deferred/dismissed candidate, with sourceId, mediaType and optional storyId/excerpt. Ready video requires recorded Studio playback and inspected speech with no known gaps.'
};
function tools(tool){return Object.entries(routes).map(([name,[method]])=>{
 const recipe=recipeTools[name];
 if(recipe)return tool(name,recipe.description+' Requires content:'+(method==='GET'?'read.':'write.'),{projectId:id,...recipe.properties},
  ['projectId',...Object.keys(recipe.properties).filter(key=>!recipe.optional?.includes(key))]);
 const properties={projectId:id,id,cursor:id,limit:{type:'integer',minimum:1,maximum:100},status:{type:'string'},query:{type:'string',maxLength:300},since:{type:'string',description:'ISO time: only records updated on or after it (list tools).'},view:{type:'string',enum:['full','summary'],description:'summary returns id, status, title, tags and times only (list tools).'},start:{type:'number'},end:{type:'number'},offset:{type:'integer',minimum:0},accountId:id};
 let required=['projectId'];
 if(!['GET','CURRENT_GET','LIST_INBOX','HISTORY'].includes(method)){Object.assign(properties,{requestId:id,expectedRevision:{type:'integer',minimum:0},data:{type:'object',description:'Typed record fields documented in CONTENT_INTELLIGENCE.md. Never publish/approve flags.'},targetId:id,targetRevision:{type:'integer',minimum:1},itemIds:{type:'array',items:id,maxItems:200},items:{type:'array',maxItems:200,items:{type:'string'}},outcomes:{type:'array',maxItems:200,items:{type:'object'}},leaseSeconds:{type:'integer',minimum:30,maximum:300},entries:{type:'array',maxItems:100,items:{type:'object'}},error:{type:'string'}});required.push('requestId','expectedRevision');}
 if(/^get_(episode$|episode_transcript$|episode_review$|story$|source_record$|reaction_run$|intake_job$)|^acquire_episode_transcript$/.test(name))required.push('id');
 if(['PUT','POST','PATCH_STATUS','PATCH_RECORD','APPEND_METRICS'].includes(method)&&!routes[name][2])required.push('id');
 if(['PUT','IMPORT'].includes(method))required.push('data');
 const keep=new Set(['projectId',...required]);
 if(['GET','LIST_INBOX','HISTORY'].includes(method)&&!required.includes('id')&&!routes[name][2])for(const k of ['cursor','limit','status','query','since','view'])keep.add(k);
 if(name==='get_episode_transcript')for(const k of ['start','end','offset','limit'])keep.add(k);
 if(name==='search_episode_transcripts'){for(const k of ['query','cursor','limit'])keep.add(k);required.push('query');}
 if(method.startsWith('CURRENT_')){keep.add('accountId');if(method==='CURRENT_SET'){keep.add('data');required.push('data');}}
 if(['PUT','IMPORT','PATCH_RECORD','APPEND_METRICS'].includes(method))keep.add('data');
 if(method==='PATCH_STATUS'){keep.add('status');keep.add('data');if(!routes[name][2])required.push('status');}
 for(const k of ({discover_source_episodes:['entries'],merge_stories:['targetId','targetRevision'],add_reaction_run_items:['items'],move_reaction_run_items:['targetId','targetRevision','itemIds'],carry_forward_reaction_items:['targetId','targetRevision','itemIds'],reorder_reaction_run:['itemIds'],complete_reaction_run:['outcomes'],claim_intake_job:['leaseSeconds'],checkpoint_intake_job:['data'],finish_intake_job:['data'],fail_intake_job:['error']}[name]||[]))keep.add(k);
 for(const property of Object.keys(properties))if(!keep.has(property))delete properties[property];
 return tool(name,(descriptions[name]||'Read or save durable project-owned intelligence. Use the exact revision, follow pagination and read back saved results.')+' Requires content:'+(['GET','CURRENT_GET','LIST_INBOX','HISTORY'].includes(method)?'read.':'write. Stable requestId binds exact route and payload; reconcile uncertain results using the same request. No implicit spend, publication or device access.'),properties,[...new Set(required)]);
 });}
async function call(config,name,input,request,{sha256Hex=webSha256}={}){
 const route=routes[name];if(!route)throw Error('Unknown intelligence tool');const {projectId,id,accountId,...rest}=input;
 if(!/^[A-Za-z0-9_-]{1,100}$/.test(projectId||''))throw Error('projectId required');
 let [method,kind,fixed,action]=route,recordId=method==='PATCH_STATUS'?id:fixed||id;let payload={...rest};delete payload.cursor;delete payload.limit;delete payload.status;delete payload.query;delete payload.start;delete payload.end;delete payload.offset;
 const base='/api/connector/intelligence/'+encodeURIComponent(projectId)+'/';
 const recipe=recipeTools[name];
 if(recipe)return request(config,recipe.method,base+'research-recipe/default'+recipe.action,recipe.method==='GET'?undefined:rest);
 if(method==='IMPORT'){const data=input.data||{},checksum=await sha256Hex(data.rawText||'');recordId='tr_'+(await sha256Hex(data.episodeId+':'+checksum)).slice(0,48);method='PUT';}
 if(method==='CURRENT_GET'){method='GET';recordId=accountId||'project';}
 if(method==='CURRENT_SET'){method='PUT';recordId=accountId||'project';payload.data={...(input.data||{}),...(accountId?{accountId}:{})};}
 if(method==='HISTORY'){method='GET';rest.status='completed';}
 if(method==='LIST_INBOX'){method='GET';rest.status='inbox';}
 const path=base+kind+(recordId?'/'+encodeURIComponent(recordId):'')+(action?'/'+action:'');
 if(method==='GET'){const q=new URLSearchParams();for(const k of ['cursor','limit','status','query','start','end','offset'])if(rest[k]!==undefined)q.set(k,rest[k]);return request(config,'GET',path+(q.size?'?'+q:''));}
 if(['PATCH_RECORD','APPEND_METRICS','PATCH_STATUS'].includes(method)){
  const data=method==='PATCH_STATUS'?{...(input.data||{}),status:fixed||input.status}:input.data;
  return request(config,'PATCH',path,{requestId:input.requestId,expectedRevision:input.expectedRevision,data,...(method==='APPEND_METRICS'?{operation:'append_metrics'}:{})});
 }
 return request(config,method,path,payload);
}
module.exports={routes,tools,call};
