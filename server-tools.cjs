'use strict';
// The tools that only talk to the itsends server: which request each one makes and what comes back. The companion
// (index.cjs) runs them over HTTPS; the server runs the same code for people who connected itsends online, without a
// computer (src/online-connection.js). So a tool behaves the same in both places.
// No Node-only requires here: the Worker bundles this file. Tools that need the person's computer stay in index.cjs.
const podcastWorkflow=require('./podcast-workflow.cjs');
const valueWorkflows=require('./value-workflows.cjs');
const intelligence=require('./intelligence.cjs');
const knowledge=require('./knowledge.cjs');
const creativeWorkspace=require('./creative-workspace.cjs');
const kitchen=require('./kitchen.cjs');
const chefPage=require('./chef.cjs');

function apiQuery(values = {}) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) {
    if (value === undefined || value === null || value === '') continue;
    search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : '';
}

function requiredString(value, name) {
  const text = String(value || '').trim();
  if (!text) throw new Error(`${name} is required`);
  return text;
}

function projectKnowledgePath(projectId, assetId) {
 const project=encodeURIComponent(requiredString(projectId,'projectId'));
 const suffix=assetId===undefined?'':'/references/'+encodeURIComponent(requiredString(assetId,'assetId'));
 return '/api/connector/content-projects/'+project+'/knowledge'+suffix;
}

function documentPath(projectId,documentId){
 return projectKnowledgePath(projectId)+'/documents/'+encodeURIComponent(requiredString(documentId,'documentId'));
}

/**
 * apiRequest and apiRequestOnce: (config, method, path, body) => the parsed answer (the first may repeat a safe request).
 * localMeetings: reads transcripts kept on this computer, or null when there is no computer.
 * cookState: where the recipe being cooked is remembered. recipeExamples: how example files are shown.
 */
function createServerTools({apiRequest,apiRequestOnce,version,sha256Hex,randomUUID,localMeetings=null,cookState,recipeExamples}) {
const api = {
  status: async (config,input={detail:'full'}) => require('./agent-reads.cjs').status({ ...await apiRequest(config, 'GET', '/api/connector/status'), connectorVersion: version },input),
  autoPublish: (config, input) => apiRequest(config, 'POST', '/api/connector/auto-publish', input),
  publishAttempts: (config, input) => apiRequest(config, 'GET', `/api/connector/publish-attempts${apiQuery(input)}`),
  retryPublish: (config, input) => apiRequest(config, 'POST', `/api/connector/schedule/${encodeURIComponent(input.scheduleId)}/retry-publish`, { confirm: input.confirm }),
  spec: (config) => apiRequest(config, 'GET', '/api/connector/spec'),
  connections: (config) => apiRequest(config, 'GET', '/api/connector/social-connections'),
  overview: (config) => apiRequest(config, 'GET', '/api/connector/social-overview'),
  instagramPosts: (config, input = {}) => apiRequest(config, 'GET', `/api/connector/instagram/posts${apiQuery(input)}`),
  threadsPosts: (config, input = {}) => apiRequest(config, 'GET', `/api/connector/threads/posts${apiQuery(input)}`),
  updateSchedule: (config, id, input) => apiRequest(config, 'PATCH', `/api/connector/schedule/${encodeURIComponent(id)}`, input),
  updateProduction: (config, id, input) => apiRequest(config, 'PATCH', `/api/connector/productions/${encodeURIComponent(id)}`, input),
  batch: (config, input) => apiRequest(config, 'POST', '/api/connector/batch', input),
  startThreadsOauth: (config, input) => apiRequest(config, 'POST', '/api/connector/social-oauth/threads/start', input),
  publishThreads: (config, id) => apiRequest(config, 'POST', `/api/connector/schedule/${encodeURIComponent(id)}/publish-threads`, { confirm: true }),
  publishStory: (config, id) => apiRequest(config, 'POST', `/api/connector/schedule/${encodeURIComponent(id)}/publish-story`, { confirm: true }),
  productions: (config, input = {}) => apiRequest(config, 'GET', `/api/connector/productions${apiQuery({ status: input.status, includeArchived: input.includeArchived === true ? 'true' : '' })}`),
  production: (config, id) => apiRequest(config, 'GET', `/api/connector/productions/${encodeURIComponent(id)}`),
  productionProgress: (config, id) => apiRequest(config, 'GET', `/api/connector/productions/${encodeURIComponent(id)}/progress`),
  createProduction: (config, input) => apiRequest(config, 'POST', '/api/connector/productions', input),
  createPlatformPack: (config, id, input) => apiRequest(config, 'POST', `/api/connector/productions/${encodeURIComponent(id)}/platform-pack`, input),
  archiveProduction: (config, id) => apiRequest(config, 'POST', `/api/connector/productions/${encodeURIComponent(id)}/archive`, {}),
  ideas: (config) => apiRequest(config, 'GET', '/api/connector/ideas'),
  createIdea: (config, input) => apiRequest(config, 'POST', '/api/connector/ideas', input),
  researchSources: (config) => apiRequest(config, 'GET', '/api/connector/research-sources'),
  createResearchSource: (config, input) => apiRequest(config, 'POST', '/api/connector/research-sources', input),
  researchItems: (config, status) => apiRequest(config, 'GET', `/api/connector/research-items${status ? `?status=${encodeURIComponent(status)}` : ''}`),
  queueDailyResearch: (config, input) => apiRequest(config, 'POST', '/api/connector/research/queue-daily', input),
  createProductionFromResearch: (config, id) => apiRequest(config, 'POST', `/api/connector/research-items/${encodeURIComponent(id)}/create-production`, {}),
  assets: (config, includeArchived = false) => apiRequest(config, 'GET', `/api/connector/assets${apiQuery({ includeArchived: includeArchived ? 'true' : '' })}`),
  allAssets: (config, includeArchived = false) => apiRequest(config, 'GET', `/api/connector/assets/all${apiQuery({ includeArchived: includeArchived ? 'true' : '' })}`),
  archiveAsset: (config, id) => apiRequest(config, 'POST', `/api/connector/assets/${encodeURIComponent(id)}/archive`, {}),
  createTextAsset: (config, input) => apiRequest(config, 'POST', '/api/connector/assets/text', input),
  createImportedMediaPackage: (config, input) => apiRequest(config, 'POST', '/api/connector/imported-media-packages', input),
  variants: (config, input = {}) => apiRequest(config, 'GET', `/api/connector/platform-variants${apiQuery({ jobId: input.productionId, includeArchived: input.includeArchived === true ? 'true' : '' })}`),
  updateVariant: (config, id, input) => apiRequest(config, 'PATCH', `/api/connector/platform-variants/${encodeURIComponent(id)}`, input),
  archiveVariant: (config, id) => apiRequest(config, 'POST', `/api/connector/platform-variants/${encodeURIComponent(id)}/archive`, {}),
  workerStatus: (config) => apiRequest(config, 'GET', '/api/connector/worker-status'),
  addSocialChannel: (config, input) => apiRequest(config, 'POST', '/api/connector/social-connections', input),
  startInstagramOauth: (config, input) => apiRequest(config, 'POST', '/api/connector/social-oauth/instagram/start', input),
  socialOauthStatus: (config, transactionId) => apiRequest(config, 'GET', `/api/connector/social-oauth/transactions/${encodeURIComponent(transactionId)}`),
  calendar: (config, input = {}) => apiRequest(config, 'GET', `/api/connector/calendar${apiQuery(input)}`),
  createScheduleDraft: (config, input) => apiRequest(config, 'POST', '/api/connector/schedule-drafts', input),
  approveSchedule: (config, id, input={}) => apiRequest(config, 'POST', `/api/connector/schedule/${encodeURIComponent(id)}/approve`, input),
  cancelSchedule: (config, id) => apiRequest(config, 'POST', `/api/connector/schedule/${encodeURIComponent(id)}/cancel`, {}),
  publishSchedule: (config, id) => apiRequest(config, 'POST', `/api/connector/schedule/${encodeURIComponent(id)}/publish`, { confirm: true })
};

async function callServerTool(config, name, input = {}) {
  if(podcastWorkflow.routes[name])return podcastWorkflow.call(config,name,input,{request:(method,url,body)=>apiRequestOnce(config,method,url,body)});
  if(valueWorkflows.routes[name])return valueWorkflows.call(config,name,input,apiRequestOnce);
  if(creativeWorkspace.routes[name])return creativeWorkspace.call(config,name,input,apiRequestOnce);
  if(kitchen.routes[name])return kitchen.call(config,name,input,apiRequestOnce,{state:cookState,examples:recipeExamples});
  if(chefPage.routes[name])return chefPage.call(config,name,input,apiRequestOnce);
  if(intelligence.routes[name])return intelligence.call(config,name,input,apiRequestOnce,{sha256Hex});
  if(knowledge.routes[name])return knowledge.call(config,name,input,{apiRequest,apiRequestOnce,apiQuery,projectKnowledgePath,version});
  switch (name) {
    case 'lookup_x_post':return apiRequestOnce(config,'POST','/api/connector/x/research/lookup',input);
    case 'search_x_posts':return apiRequestOnce(config,'POST','/api/connector/x/research/search',input);
    case 'save_meeting_summary':{const {transcriptId,...card}=input;if(!/^vtr_[a-f0-9-]{36}$/.test(String(transcriptId||'')))throw Error('Give transcriptId (from list or search).');return apiRequestOnce(config,'POST','/api/connector/transcripts/'+transcriptId+'/summary',card);}
    case 'list_meeting_transcripts':case 'search_meeting_transcripts':case 'get_meeting_transcript':{
      // Round 20: itsends keeps transcripts on the server (room Transcribe, voice notes, takes). Locally imported ones
      // (meeting-library.cjs) still answer for their sessionId and join the list and search results.
      const qs=o=>Object.entries(o).filter(([,v])=>v!==undefined&&v!==null&&v!=='').map(([k,v])=>encodeURIComponent(k)+'='+encodeURIComponent(v)).join('&');
      const local=async op=>{if(!localMeetings)return null;try{return await localMeetings(config,op,input);}catch{return null;}};
      if(name==='get_meeting_transcript'){
        if(input.sessionId&&!input.transcriptId&&localMeetings)return localMeetings(config,'get',input);
        if(!input.transcriptId)throw Error('Give transcriptId (from list_meeting_transcripts or search_meeting_transcripts).');
        if(input.format==='markdown')return {...await apiRequest(config,'GET','/api/connector/transcripts/'+input.transcriptId+'/markdown?'+qs({format:'json',fromTurn:input.fromTurn})),untrustedContent:true};
        return apiRequest(config,'GET','/api/connector/transcripts/'+input.transcriptId+'?'+qs({offset:input.offset,limit:input.limit,around:input.around,span:input.span,words:input.words?1:undefined}));
      }
      if(name==='list_meeting_transcripts'){const remote=await apiRequest(config,'GET','/api/connector/transcripts?'+qs({kind:input.kind,limit:input.limit,before:input.before,from:input.from,to:input.to}));const imported=await local('list');return {...remote,...(imported?.meetings?.length?{localImports:imported.meetings}:{}),privacy:'Text only: itsends keeps no audio of these. Private data for this authorized agent.'};}
      const remote=await apiRequest(config,'GET','/api/connector/transcripts/search?'+qs({q:input.query,kind:input.kind,speaker:input.speaker,from:input.from,to:input.to,transcriptId:input.transcriptId,limit:input.limit,cursor:input.cursor}));
      const imported=input.transcriptId||input.cursor?null:await local('search');
      return {...remote,...(imported?.matches?.length?{localImportMatches:imported.matches.slice(0,3)}:{}),...(remote.candidates?.length?{next:'Open the best hit with get_meeting_transcript {transcriptId, around}. Note what you found before searching again.'}:{hint:'Nothing matched. Try other words (a name, a topic, the language of the meeting), a wider date range, or list_meeting_transcripts with from/to to read summaries.'})};
    }
    case 'plan_interview_meeting':{const planned=await apiRequestOnce(config,'POST','/api/connector/studio/interview/meetings',input);const at=Date.parse(planned?.meeting?.startsAt||input.startsAt||'');return Number.isFinite(at)?{...planned,afterRecording:{checkFrom:new Date(at+3600000).toISOString(),every:'20 minutes',stopAfter:'the take appears in get_after_recording_queue, or 6 hours',tool:'get_after_recording_queue',guide:'get_connector_guide topic after-recording',note:'If your client can schedule work, schedule this check now; otherwise ask the host to tell you when the interview is done.'}}:planned;}
    case 'list_interview_meetings':return apiRequest(config,'GET','/api/connector/studio/interview/meetings');
    case 'get_interview_meeting':return apiRequest(config,'GET','/api/connector/studio/interview/meetings/'+encodeURIComponent(input.meetingId));
    case 'cancel_interview_meeting':{const {meetingId,...body}=input;return apiRequestOnce(config,'POST','/api/connector/studio/interview/meetings/'+encodeURIComponent(meetingId)+'/cancel',body);}
    case 'send_meeting_invitation':{const {meetingId,...body}=input,base='/api/connector/studio/interview/meetings/'+encodeURIComponent(meetingId)+'/invitation';if(body.confirm!==true)return {...await apiRequest(config,'GET',base+(body.durationMinutes?'?durationMinutes='+body.durationMinutes:'')),sent:false,next:'Show these recipients and the time to the person. Send only after they approve, with confirm:true, the exact recipients and a requestId.'};return apiRequestOnce(config,'POST',base,body);}
    case 'get_meeting_guest_link':return apiRequest(config,'GET','/api/connector/studio/interview/meetings/'+encodeURIComponent(input.meetingId)+'/guest-link');
    case 'set_meeting_cues':{const {meetingId,...body}=input;return apiRequestOnce(config,'POST','/api/connector/studio/interview/meetings/'+encodeURIComponent(meetingId)+'/cues',body);}
    case 'list_guest_profiles':return apiRequest(config,'GET','/api/connector/studio/guests'+(input.query?'?query='+encodeURIComponent(input.query):''));
    case 'get_guest_profile':return apiRequest(config,'GET','/api/connector/studio/guests/'+encodeURIComponent(input.profileId));
    case 'save_guest_profile':return apiRequestOnce(config,'POST','/api/connector/studio/guests',input);
    case 'import_guest_profile_cards':{const {episodeId,...body}=input;return apiRequestOnce(config,'POST','/api/connector/studio/podcasts/'+encodeURIComponent(episodeId)+'/commands',{...body,operation:'import_guest_profile'});}
    case 'read_social_post_link':return apiRequestOnce(config,'POST','/api/connector/instagram/discovery/read-link',input);
    case 'list_guest_recordings':return apiRequest(config,'GET','/api/connector/studio/interview/rooms/'+encodeURIComponent(input.roomId)+'/guest-recordings');
    case 'create_interview_room':return apiRequestOnce(config,'POST','/api/connector/studio/interview/rooms',input);
    case 'list_interview_sessions':return apiRequest(config,'GET','/api/connector/studio/interview/rooms');
    case 'get_interview_room':case 'get_invite_link':return apiRequest(config,'GET','/api/connector/studio/interview/rooms/'+encodeURIComponent(input.roomId)+(name==='get_invite_link'?'/invite':''));
    case 'revoke_invite_link':{const {roomId,...body}=input;return apiRequestOnce(config,'POST','/api/connector/studio/interview/rooms/'+encodeURIComponent(roomId)+'/revoke',body);}
    case 'get_teleprompter':{const result=await apiRequest(config,'GET','/api/connector/studio/sessions/'+encodeURIComponent(input.sessionId));return {sessionId:result.session.id,revision:result.session.revision,teleprompter:result.session.teleprompter,untrustedContent:true};}
    case 'upsert_teleprompter_script':case 'remove_teleprompter_script':case 'set_teleprompter_settings':case 'control_teleprompter':{const {sessionId,...body}=input;const operation={upsert_teleprompter_script:'prompter_upsert',remove_teleprompter_script:'prompter_remove',set_teleprompter_settings:'prompter_settings',control_teleprompter:'prompter_control'}[name];return apiRequestOnce(config,'POST','/api/connector/studio/sessions/'+encodeURIComponent(sessionId)+'/commands',{operation,...body});}
    case 'get_studio_capabilities':return {...await apiRequest(config,'GET','/api/connector/studio/capabilities'),localMeetingTranscriptTools:Boolean(localMeetings),automaticMeetingTranscription:false};
    case 'create_rundown':return apiRequest(config,'POST','/api/connector/studio/sessions',{requestId:input.requestId,title:input.title,mode:'reaction',...(input.deviceId?{deviceId:input.deviceId}:{})});
    case 'list_rundowns':return apiRequest(config,'GET','/api/connector/studio/sessions');
    case 'get_studio_light':return apiRequest(config,'GET','/api/connector/studio/sessions/'+encodeURIComponent(input.sessionId)+'/light');
    case 'get_camera_snapshot':{const {sessionId,...query}=input;return apiRequestOnce(config,'GET','/api/connector/studio/sessions/'+encodeURIComponent(sessionId)+'/camera-snapshot'+apiQuery(query));}
    case 'link_studio_content_account':{const {sessionId,...body}=input;return apiRequest(config,'POST','/api/connector/studio/sessions/'+encodeURIComponent(sessionId)+'/commands',{operation:'project_account',...body});}
    case 'get_rundown':{const {sessionId,...query}=input;return apiRequest(config,'GET','/api/connector/studio/sessions/'+encodeURIComponent(sessionId)+apiQuery(query));}
    case 'add_rundown_items':case 'update_rundown_item':case 'reorder_rundown':case 'remove_rundown_item':case 'clear_rundown':case 'set_studio_light':{
      const {sessionId,...body}=input;const operation={add_rundown_items:'add_many',update_rundown_item:'update',reorder_rundown:'reorder',remove_rundown_item:'remove',clear_rundown:'clear',set_studio_light:'light'}[name];
      return apiRequest(config,'POST','/api/connector/studio/sessions/'+encodeURIComponent(sessionId)+'/commands',{operation,...body});
    }
    case 'list_recordings':return apiRequest(config,'GET','/api/connector/studio/recordings');
    case 'get_after_recording_queue':{const [r,e]=await Promise.all([apiRequest(config,'GET','/api/connector/studio/recordings'),apiRequest(config,'GET','/api/connector/studio/podcasts')]);const queue=require('./after-recording-queue.cjs').afterRecordingQueue(r.recordings||r.sessions||[],e.episodes||[]);return {queue,guide:'get_connector_guide topic after-recording',untrustedContent:true};}
    case 'get_recording':case 'get_session_feedback':return apiRequest(config,'GET','/api/connector/studio/sessions/'+encodeURIComponent(input.sessionId)+(name==='get_recording'?'/recording':'/feedback'));
    case 'get_taste_profile':return apiRequest(config,'GET','/api/connector/studio/taste');
    case 'update_taste_profile':return apiRequest(config,'POST','/api/connector/studio/taste',input);
    case 'get_studio_settings':return apiRequest(config,'GET','/api/connector/studio/settings'+apiQuery(input));
    case 'set_studio_settings':return apiRequest(config,'PUT','/api/connector/studio/settings',input);
    case 'list_x_posts': return apiRequest(config,'GET',`/api/connector/x/posts${apiQuery(input)}`);
    case 'get_launch_waitlist_status':return apiRequest(config,'GET','/api/connector/launch-waitlist/status');
    case 'list_launch_waitlist':return apiRequest(config,'GET','/api/connector/launch-waitlist'+apiQuery(input));
    case 'create_comment_dm_rule': return apiRequestOnce(config,'POST','/api/connector/instagram/comment-dm/rules',{...input,requestId:input.requestId || randomUUID()});
    case 'list_comment_dm_rules': return apiRequest(config,'GET',`/api/connector/instagram/comment-dm/rules${apiQuery(input)}`);
    case 'update_comment_dm_rule': return apiRequest(config,'PUT','/api/connector/instagram/comment-dm/rules',input);
    case 'pause_comment_dm_rule': return apiRequest(config,'PUT','/api/connector/instagram/comment-dm/rules',{...input,active:false});
    case 'delete_comment_dm_rule': return apiRequest(config,'DELETE','/api/connector/instagram/comment-dm/rules',input);
    case 'list_comment_dm_deliveries': return apiRequest(config,'GET',`/api/connector/instagram/comment-dm/deliveries${apiQuery(input)}`);
    case 'get_dm_agent': return apiRequest(config,'GET',`/api/connector/instagram/comment-dm/agent${apiQuery(input)}`);
    case 'update_dm_agent': return apiRequest(config,'PUT','/api/connector/instagram/comment-dm/agent',input);
    case 'list_leads': return apiRequest(config,'GET',`/api/connector/instagram/comment-dm/leads${apiQuery(input)}`);
    case 'update_lead': return apiRequest(config,'PUT','/api/connector/instagram/comment-dm/leads',input);
    case 'export_leads': return apiRequest(config,'GET',`/api/connector/instagram/comment-dm/export${apiQuery(input)}`);
    case 'get_trial_policy': return apiRequest(config,'GET',`/api/connector/instagram/trials/policy${apiQuery(input)}`);
    case 'set_trial_policy': return apiRequest(config,'PUT','/api/connector/instagram/trials/policy',input);
    case 'send_trial_to_phone': if(input.confirm!==true)throw Error('confirmation_required');return apiRequest(config,'POST','/api/connector/instagram/trials/send-to-phone',input);
    case 'undo_trial_graduation': return apiRequest(config,'POST','/api/connector/instagram/trials/undo-graduation',input);
    case 'refresh_trial_reels': return apiRequest(config,'POST','/api/connector/instagram/trials/refresh',input);
    case 'list_trial_reels': return apiRequest(config,'GET',`/api/connector/instagram/trials/reels${apiQuery(input)}`);
    case 'mark_trial_graduated': return apiRequest(config,'POST','/api/connector/instagram/trials/graduated',input);
    case 'get_instagram_discovery_status':return apiRequestOnce(config,'GET','/api/connector/instagram/discovery/status'+apiQuery(input));
    case 'list_instagram_discovery_media':return apiRequestOnce(config,'GET','/api/connector/instagram/discovery/media'+apiQuery(input));
    case 'get_instagram_discovery_watchlist':return apiRequestOnce(config,'GET','/api/connector/instagram/discovery/watchlist'+apiQuery(input));
    case 'set_instagram_discovery_watchlist':return apiRequestOnce(config,'PUT','/api/connector/instagram/discovery/watchlist',input);
    case 'sync_instagram_discovery_target':return apiRequestOnce(config,'POST','/api/connector/instagram/discovery/sync',input);
    case 'get_instagram_overview': return apiRequest(config,'GET',`/api/connector/instagram/hub/overview${apiQuery(input)}`);
    case 'list_instagram_inbox': return apiRequest(config,'GET',`/api/connector/instagram/hub/inbox${apiQuery(input)}`);
    case 'sync_instagram_data': return apiRequest(config,'POST','/api/connector/instagram/hub/sync',input);
    case 'draft_instagram_reply': return apiRequest(config,'POST','/api/connector/instagram/hub/draft',input);
    case 'send_instagram_reply': return apiRequestOnce(config,'POST','/api/connector/instagram/hub/send',input);
    case 'review_instagram_inbox_item': return apiRequest(config,'POST','/api/connector/instagram/hub/review',input);
    case 'subscribe_instagram_webhooks': return apiRequest(config,'POST','/api/connector/instagram/hub/subscribe',input);
    case 'get_content_machine_status': return api.status(config,input);
    case 'list_social_connections': return api.connections(config);
    case 'get_social_overview': return api.overview(config);
    case 'list_post_feedback': return apiRequest(config,'GET','/api/connector/post-feedback'+apiQuery({scheduleId:input.scheduleId,platform:input.platform,limit:input.limit}));
    case 'list_social_goals': return apiRequest(config,'GET','/api/connector/social-goals');
    case 'set_social_goal': return apiRequest(config,'POST','/api/connector/social-goals',{requestId:input.requestId,platform:input.platform,metric:input.metric,target:input.target,...(input.platformAccountId?{platformAccountId:input.platformAccountId}:{}),...(input.emailOnReach!==undefined?{emailOnReach:!!input.emailOnReach}:{})});
    case 'archive_social_goal': {if(!/^goal_[a-f0-9-]{36}$/.test(String(input.goalId||'')))throw Error('Invalid goalId.');return apiRequest(config,'DELETE','/api/connector/social-goals/'+input.goalId);}
    case 'list_instagram_posts': return api.instagramPosts(config, input);
    case 'list_threads_posts': return api.threadsPosts(config, input);
    case 'replace_scheduled_media':return apiRequestOnce(config,'POST','/api/connector/schedule-media-replacement',input);
    case 'update_scheduled_post': {
      const { scheduleId, ...body } = input;
      return api.updateSchedule(config, requiredString(scheduleId, 'scheduleId'), body);
    }
    case 'update_production': {
      const { productionId, ...body } = input;
      return api.updateProduction(config, requiredString(productionId, 'productionId'), body);
    }
    case 'batch_update': return api.batch(config, input);
    case 'list_productions': return api.productions(config, input);
    case 'get_production': return api.production(config, requiredString(input.productionId, 'productionId'));
    case 'get_production_progress': return api.productionProgress(config, requiredString(input.productionId, 'productionId'));
    case 'create_production': return api.createProduction(config, input);
    case 'list_content_ideas': return api.ideas(config);
    case 'create_content_idea': return api.createIdea(config, { ...input, source: 'agent' });
    case 'list_research_sources': return api.researchSources(config);
    case 'add_research_source': return api.createResearchSource(config, input);
    case 'list_research_items': return api.researchItems(config, input.status);
    case 'queue_daily_research': return api.queueDailyResearch(config, input);
    case 'create_production_from_research': return api.createProductionFromResearch(config, requiredString(input.researchItemId, 'researchItemId'));
    case 'list_ready_assets': return api.assets(config, input.includeArchived === true);
    case 'list_assets': return api.allAssets(config, input.includeArchived === true);
    case 'create_text_asset': return api.createTextAsset(config, input);
    case 'create_imported_media_package': return api.createImportedMediaPackage(config, input);
    case 'list_platform_variants': return api.variants(config, input);
    case 'create_platform_pack': {
      const productionId = requiredString(input.productionId, 'productionId');
      const { productionId: _ignored, ...body } = input;
      return api.createPlatformPack(config, productionId, body);
    }
    case 'update_platform_variant': {
      const variantId = requiredString(input.variantId, 'variantId');
      const { variantId: _ignored, ...body } = input;
      return api.updateVariant(config, variantId, body);
    }
    case 'archive_asset': return api.archiveAsset(config, requiredString(input.assetId, 'assetId'));
    case 'archive_platform_variant': return api.archiveVariant(config, requiredString(input.variantId, 'variantId'));
    case 'archive_production': return api.archiveProduction(config, requiredString(input.productionId, 'productionId'));
    case 'get_worker_status': return api.workerStatus(config);
    case 'add_social_channel': return api.addSocialChannel(config, input);
    case 'start_social_oauth': {
      if(['youtube','tiktok'].includes(input.platform))return apiRequestOnce(config,'POST',`/api/connector/social-oauth/${input.platform}/start`,{platformAccountId:requiredString(input.platformAccountId,'platformAccountId'),...(input.features?{features:input.features}:{}),...(input.authorizationMode?{authorizationMode:input.authorizationMode}:{})});
      if(input.platform==='instagram-discovery')return apiRequestOnce(config,'POST','/api/connector/social-oauth/instagram-discovery/start',{platformAccountId:requiredString(input.platformAccountId,'platformAccountId'),...(input.pageId?{pageId:input.pageId}:{}),...(input.businessManagerAccess!==undefined?{businessManagerAccess:input.businessManagerAccess}:{})});
      if (input.platform === 'linkedin') return apiRequest(config,'POST','/api/connector/social-oauth/linkedin/start',{platformAccountId:requiredString(input.platformAccountId,'platformAccountId')});
      if (input.platform === 'facebook') return apiRequestOnce(config,'POST','/api/connector/social-oauth/facebook/start',{platformAccountId:requiredString(input.platformAccountId,'platformAccountId'),...(input.manage===true?{manage:true}:{}),...(input.rerequest===true?{rerequest:true}:{})});
      if (input.platform === 'x') return apiRequest(config,'POST','/api/connector/social-oauth/x/start',{platformAccountId:requiredString(input.platformAccountId,'platformAccountId'),...(input.features?{features:input.features}:{})});
      if (input.platform === 'threads') return api.startThreadsOauth(config, { platformAccountId: requiredString(input.platformAccountId, 'platformAccountId') });
      if (input.platform !== 'instagram') throw new Error('Unsupported OAuth provider.');
      return api.startInstagramOauth(config, { platformAccountId: requiredString(input.platformAccountId, 'platformAccountId'), ...(input.features ? {features:input.features} : {}) });
    }
    case 'start_linkedin_page_oauth':return apiRequestOnce(config,'POST','/api/connector/social-oauth/linkedin-pages/start',{platformAccountId:requiredString(input.platformAccountId,'platformAccountId')});
    case 'list_linkedin_page_choices':return apiRequest(config,'GET',`/api/connector/social-oauth/linkedin-pages/transactions/${encodeURIComponent(requiredString(input.transactionId,'transactionId'))}/pages${apiQuery(input.start===undefined?{}:{start:input.start})}`);
    case 'select_linkedin_page':if(input.confirm!==true)throw Error('Explicit Page selection confirmation is required.');return apiRequestOnce(config,'POST',`/api/connector/social-oauth/linkedin-pages/transactions/${encodeURIComponent(requiredString(input.transactionId,'transactionId'))}/select`,{organizationId:requiredString(input.organizationId,'organizationId'),confirm:true});
    case 'list_facebook_page_choices':return apiRequest(config,'GET',`/api/connector/social-oauth/facebook/transactions/${encodeURIComponent(requiredString(input.transactionId,'transactionId'))}/pages`);
    case 'select_facebook_pages':if(input.confirm!==true)throw Error('Explicit Page selection confirmation is required.');if(!Array.isArray(input.pageIds)||!input.pageIds.length)throw Error('pageIds is required.');return apiRequestOnce(config,'POST',`/api/connector/social-oauth/facebook/transactions/${encodeURIComponent(requiredString(input.transactionId,'transactionId'))}/select`,{pageIds:input.pageIds,confirm:true,...(input.assignments?{assignments:input.assignments}:{})});
    case 'get_social_oauth_status': return api.socialOauthStatus(config, requiredString(input.transactionId, 'transactionId'));
    case 'get_posting_schedule':return apiRequest(config,'GET',`/api/connector/posting-schedules/${encodeURIComponent(requiredString(input.platformAccountId,'platformAccountId'))}`);
    case 'set_posting_schedule':{const {platformAccountId,...body}=input;return apiRequestOnce(config,'PUT',`/api/connector/posting-schedules/${encodeURIComponent(requiredString(platformAccountId,'platformAccountId'))}`,body);}
    case 'analyze_posting_times':{const {platformAccountId,...body}=input;return apiRequestOnce(config,'POST',`/api/connector/posting-schedules/${encodeURIComponent(requiredString(platformAccountId,'platformAccountId'))}/analyze`,body);}
    case 'get_calendar_entry':return apiRequest(config,'GET',`/api/connector/schedule/${encodeURIComponent(requiredString(input.scheduleId,'scheduleId'))}${input.section?'?section='+encodeURIComponent(input.section):''}`);
    case 'list_calendar': return api.calendar(config, input);
    case 'create_drop': return apiRequest(config,'POST','/api/connector/drops',input);
    case 'get_drop': return apiRequest(config,'GET',`/api/connector/drops/${encodeURIComponent(requiredString(input.dropId,'dropId'))}`);
    case 'approve_drop': return apiRequest(config,'POST',`/api/connector/drops/${encodeURIComponent(requiredString(input.dropId,'dropId'))}/approve`,{});
    case 'update_drop': {const {dropId,...body}=input;return apiRequest(config,'PATCH',`/api/connector/drops/${encodeURIComponent(requiredString(dropId,'dropId'))}`,body);}
    case 'validate_scheduled_post': return apiRequest(config,'GET',`/api/connector/schedule/${encodeURIComponent(requiredString(input.scheduleId,'scheduleId'))}/validate`);
    case 'link_external_publication':
      if(input.confirm!==true)throw new Error('Exact publication review and confirm=true required');
      return apiRequest(config,'POST',`/api/connector/schedule/${encodeURIComponent(requiredString(input.scheduleId,'scheduleId'))}/link-publication`,input);
    case 'set_publishing_notifications': return apiRequest(config,'POST','/api/connector/notification-preferences',input);
    case 'set_auto_publish':
      if (input.enabled && input.confirm !== true) throw new Error('Explicit human intent and confirm=true are required for automatic publishing');
      return api.autoPublish(config, input);
    case 'list_publish_attempts': return api.publishAttempts(config,input);
    case 'retry_failed_publish':
      if (input.confirm !== true) throw new Error('Explicit human intent and confirm=true are required to retry');
      return api.retryPublish(config,input);
    case 'list_content_projects': return apiRequest(config,'GET','/api/connector/content-projects'+apiQuery(input));
    case 'get_account_content_context': return apiRequest(config,'GET','/api/connector/content-projects/account-context'+apiQuery(input));
    case 'list_content_project_reference_categories': return apiRequest(config,'GET',projectKnowledgePath(input.projectId)+'/categories');
    case 'set_content_project_reference_categories': { const {projectId,...body}=input;return apiRequest(config,'PUT',projectKnowledgePath(projectId)+'/categories',body); }
    case 'list_content_project_documents': return apiRequest(config,'GET',projectKnowledgePath(input.projectId)+'/documents'+apiQuery({cursor:input.cursor}));
    case 'get_content_project_document': {const {projectId,documentId,...query}=input;if(query.query&&query.meaning===undefined)query.meaning=true;return apiRequest(config,'GET',documentPath(projectId,documentId)+apiQuery(query));}
    case 'get_content_project': {const {projectId,...query}=input;return apiRequest(config,'GET','/api/connector/content-projects/'+encodeURIComponent(requiredString(projectId,'projectId'))+apiQuery(query));}
    case 'create_content_project': return apiRequest(config,'POST','/api/connector/content-projects',input);
    case 'update_content_project': {const {projectId,...body}=input;return apiRequest(config,'PUT','/api/connector/content-projects/'+encodeURIComponent(requiredString(projectId,'projectId')),body);}
    case 'append_content_project_memory': {const {projectId,...body}=input;return apiRequest(config,'POST','/api/connector/content-projects/'+encodeURIComponent(requiredString(projectId,'projectId'))+'/memory',body);}
    case 'list_reaction_library':return apiRequest(config,'GET','/api/connector/studio/reaction-library'+apiQuery(input));
    case 'create_schedule_draft': {
      if (!input.platformAccountId && !input.platform) throw new Error('platformAccountId or platform is required');
      return api.createScheduleDraft(config, input);
    }
    case 'approve_scheduled_post': return api.approveSchedule(config, requiredString(input.scheduleId, 'scheduleId'),{expectedRevision:input.expectedRevision});
    case 'publish_scheduled_instagram_post': {
      if (input.confirm !== true) throw new Error('confirm must be true after explicit human confirmation');
      return api.publishSchedule(config, requiredString(input.scheduleId, 'scheduleId'));
    }
    case 'refresh_video_connection':return apiRequestOnce(config,'POST',`/api/connector/social-connections/${encodeURIComponent(requiredString(input.platformAccountId,'platformAccountId'))}/refresh`,{});
    case 'disconnect_video_connection':
      if(input.confirm!==true)throw new Error('Explicit human disconnect confirmation required');
      return apiRequestOnce(config,'POST',`/api/connector/social-connections/${encodeURIComponent(requiredString(input.platformAccountId,'platformAccountId'))}/disconnect`,{confirm:true});
    case 'get_tiktok_profile':return apiRequest(config,'GET','/api/connector/tiktok/display/profile?'+new URLSearchParams({platformAccountId:requiredString(input.platformAccountId,'platformAccountId')}));
    case 'list_tiktok_videos':return apiRequest(config,'GET','/api/connector/tiktok/display/videos?'+new URLSearchParams({platformAccountId:requiredString(input.platformAccountId,'platformAccountId'),...(input.limit!==undefined?{limit:String(input.limit)}:{}),...(input.cursor?{cursor:input.cursor}:{})}));
    case 'get_tiktok_business_status':return apiRequest(config,'GET','/api/connector/tiktok/business/status?'+new URLSearchParams({platformAccountId:requiredString(input.platformAccountId,'platformAccountId')}));
    case 'start_tiktok_business_connection':return apiRequestOnce(config,'POST','/api/connector/social-oauth/tiktok-business/start',{platformAccountId:requiredString(input.platformAccountId,'platformAccountId')});
    case 'disconnect_tiktok_business_connection':if(input.confirm!==true)throw Error('Explicit human intent and confirm=true required');return apiRequestOnce(config,'POST','/api/connector/tiktok/business/disconnect',{platformAccountId:requiredString(input.platformAccountId,'platformAccountId'),confirm:true});
    case 'get_tiktok_creator_review':return apiRequest(config,'GET',`/api/connector/schedule/${encodeURIComponent(requiredString(input.scheduleId,'scheduleId'))}/tiktok-review`);
    case 'list_tiktok_review_queue':return apiRequest(config,'GET','/api/connector/tiktok/review-queue');
    case 'publish_scheduled_facebook_post':
      if(input.confirm!==true)throw new Error('Explicit human confirmation is required');
      return apiRequestOnce(config,'POST',`/api/connector/schedule/${encodeURIComponent(requiredString(input.scheduleId,'scheduleId'))}/publish-facebook`,{confirm:true});
    case 'publish_scheduled_youtube_post':
    case 'publish_scheduled_tiktok_post':
      if(input.confirm!==true)throw new Error('Exact human confirmation is required');
      return apiRequestOnce(config,'POST',`/api/connector/schedule/${encodeURIComponent(requiredString(input.scheduleId,'scheduleId'))}/publish-${name.includes('youtube')?'youtube':'tiktok'}`,{confirm:true});
    case 'publish_scheduled_linkedin_post':
      if(input.confirm!==true)throw new Error('Explicit human confirmation is required');
      return apiRequest(config,'POST',`/api/connector/schedule/${encodeURIComponent(requiredString(input.scheduleId,'scheduleId'))}/publish-linkedin`,{confirm:true,...(input.providerPostId?{providerPostId:input.providerPostId}:{})});
    case 'get_community_workspace': return apiRequest(config,'GET','/api/connector/community/workspace');
    case 'create_community_draft': return apiRequest(config,'POST','/api/connector/community/draft',input);
    case 'review_community_draft': return apiRequest(config,'POST','/api/connector/community/review',input);
    case 'create_x_community_post': return apiRequest(config,'POST','/api/connector/x/community-posts',input);
    case 'list_x_community_posts': return apiRequest(config,'GET','/api/connector/x/community-posts?'+new URLSearchParams(input));
    case 'get_x_community_settings': return apiRequest(config,'GET','/api/connector/x/community-settings?platformAccountId='+encodeURIComponent(input.platformAccountId));
    case 'set_x_community_settings': return apiRequest(config,'PUT','/api/connector/x/community-settings',input);
    case 'list_x_home_timeline': return apiRequest(config,'POST','/api/connector/x/research/home',input);
    case 'list_x_watchlist_posts': return apiRequest(config,'POST','/api/connector/x/research/watchlist-fetch',input);
    case 'set_x_research_watchlist': return apiRequest(config,'PUT','/api/connector/x/research/watchlist',input);
    case 'get_x_research_watchlist': return apiRequest(config,'GET','/api/connector/x/research/watchlist?'+new URLSearchParams(input));
    case 'set_research_budget': return apiRequest(config,'PUT','/api/connector/x/research/budget',input);
    case 'get_research_budget': return apiRequest(config,'GET','/api/connector/x/research/budget');
    case 'get_x_research_snapshots': return apiRequest(config,'GET','/api/connector/x/research/snapshots?'+new URLSearchParams(input));
    case 'search_activity_logs':{const q=new URLSearchParams();for(const k of ['query','actor','category','outcome','since','until','cursor'])if(input[k])q.set(k,String(input[k]));if(input.includeReads)q.set('reads','1');if(input.limit)q.set('limit',String(input.limit));return apiRequest(config,'GET','/api/connector/logs'+(q.size?'?'+q:''));}
    case 'search_media_library':{const q=new URLSearchParams();for(const k of ['query','category','cursor'])if(input[k])q.set(k,String(input[k]));if(input.limit)q.set('limit',String(input.limit));return apiRequest(config,'GET','/api/connector/media'+(q.size?'?'+q:''));}
    case 'get_social_costs': return apiRequest(config,'GET','/api/connector/x/research/costs');
    case 'publish_scheduled_x_post':
      if(input.confirm!==true)throw new Error('Explicit human confirmation is required');
      return apiRequest(config,'POST',`/api/connector/schedule/${encodeURIComponent(requiredString(input.scheduleId,'scheduleId'))}/publish-x`,{confirm:true,...(input.providerPostId?{providerPostId:input.providerPostId}:{})});
    case 'get_x_spend_cap_hold': return apiRequest(config,'GET','/api/connector/x/spend-cap');
    case 'clear_x_spend_cap_hold': return apiRequest(config,'POST','/api/connector/x/spend-cap',{action:'clear',confirm:input.confirm});
    case 'publish_scheduled_threads_post':
    case 'publish_scheduled_instagram_story': {
      if (input.confirm !== true) throw new Error('Explicit human confirmation is required: confirm must be true');
      return (name === 'publish_scheduled_threads_post' ? api.publishThreads : api.publishStory)(config, requiredString(input.scheduleId, 'scheduleId'));
    }
    case 'cancel_scheduled_post': return api.cancelSchedule(config, requiredString(input.scheduleId, 'scheduleId'));
    case 'list_unified_instagram_inbox': return apiRequest(config,'GET',`/api/connector/instagram/hub/unified${apiQuery(input)}`);
    case 'get_instagram_reply_policy': return apiRequest(config,'GET',`/api/connector/instagram/hub/reply-policy${apiQuery(input)}`);
    case 'set_instagram_reply_policy': return apiRequest(config,'POST','/api/connector/instagram/hub/reply-policy',input);
    case 'search_docs':{const q=String(input.query||'').trim();if(!q)throw Error('Ask a question in query.');try{return await apiRequest(config,'GET','/api/connector/docs/search?'+new URLSearchParams({q,...(input.limit?{limit:String(input.limit)}:{})}));}catch(error){if(error.statusCode===404)return {passages:[],meaning:{status:'unavailable'},hint:'This itsends server does not have docs search yet. Read get_connector_guide (topic overview, then the topic index) instead.'};throw error;}}
    default: throw new Error(`Unknown tool: ${name}`);
  }
}
return {api,callServerTool};
}

function mcpResult(value) {
  if(value?.source==='project_reference_image'){const {data,...metadata}=value;return {content:[{type:'text',text:JSON.stringify(metadata)},{type:'image',mimeType:value.mimeType,data}],structuredContent:metadata};}
  if(value?.source==='studio_camera_snapshot'&&value.available===true){const {data,...metadata}=value;return {content:[{type:'text',text:JSON.stringify(metadata,null,2)},{type:'image',mimeType:'image/jpeg',data}],structuredContent:metadata};}

  const content = [{ type: 'text', text: JSON.stringify(value, null, 2) }];
  if (value?.source === 'instagram_live' && Array.isArray(value.posts)) {
    for (const post of value.posts.slice(0, 12)) {
      const uri = safeInstagramPreviewUrl(post.previewUrl);
      if (!uri) continue;
      content.push({
        type: 'resource_link',
        uri,
        name: `Instagram preview ${String(post.id || '').slice(0, 32)}`,
        title: `Instagram ${post.mediaProductType || post.mediaType || 'media'} preview`,
        mimeType: 'image/jpeg'
      });
    }
  }
  return { content, structuredContent: value, ...(value?.ok === false && value?.failed > 0 ? { isError: true } : {}) };
}

function safeInstagramPreviewUrl(value) {
  try {
    const url = new URL(String(value || ''));
    if (url.protocol !== 'https:') return '';
    if (!url.hostname.endsWith('.cdninstagram.com') && !url.hostname.endsWith('.fbcdn.net')) return '';
    return url.toString();
  } catch {
    return '';
  }
}

function toolFeature(name) {
  if(kitchen.routes[name])return 'content_production';
  if(chefPage.routes[name])return 'content_production';
  if(podcastWorkflow.routes[name]||name==='render_podcast_episode')return 'studio';
  if(['get_posting_schedule','set_posting_schedule','analyze_posting_times'].includes(name))return 'scheduler';
  if(['lookup_x_post','search_x_posts'].includes(name))return 'x_research';
  if(/audience_pdf|launch_waitlist/.test(name))return 'content_production';
  if(valueWorkflows.routes[name])return 'content_production';
  if(creativeWorkspace.routes[name])return 'content_production';
  if(intelligence.routes[name]||knowledge.routes[name])return 'content_production';
  if(/content_project|content_workspace|account_content_context/.test(name))return 'content_production';
  if(/local_clip_storage/.test(name))return 'studio';
  if(/meeting_transcript|meeting_summary|studio|rundown|recording|session_feedback|taste_profile|camera_snapshot|interview|invite_link/.test(name))return 'studio';
  if (/community/.test(name)) return 'community';
  if (/trial/.test(name)) return 'trial_reels';
  if (/comment_dm|dm_agent|dm_lead/.test(name)) return 'comment_dm';
  if (/instagram_inbox|instagram_reply|instagram_webhooks/.test(name)) return 'inbox';
  if (/research_budget|x_.*(?:timeline|watchlist|snapshot)|social_costs/.test(name)) return 'x_research';
  if (/instagram/.test(name)) return 'instagram';
  if (/threads/.test(name)) return 'threads';
  if(/youtube/.test(name))return 'youtube';
  if(/tiktok/.test(name))return 'tiktok';
  if (/linkedin/.test(name)) return 'linkedin';
  if (/(?:^|_)x(?:_|$)/.test(name)) return 'x';
  if (/clip_package|calendar|schedul|drop|publish|auto_publish|batch_update/.test(name)) return 'scheduler';
  if (/asset|local_media|local_text/.test(name)) return 'assets';
  if (/production|platform_variant|platform_pack/.test(name)) return 'content_production';
  return null;
}

/** The tools an edition offers: switched-off features and platforms are left out. */
function toolsForEdition(tools,edition,feature=toolFeature) {
  return tools.filter(t=>!feature(t.name) || edition.features.includes(feature(t.name))).map(t=>{
    const copy=JSON.parse(JSON.stringify(t));
    for(const [key,property] of Object.entries(copy.inputSchema.properties || {})) {
      const field=property.items || property;
      if (key==='platform' || /Platforms$/.test(key)) {
        if (field.enum)field.enum=field.enum.filter(p=>edition.features.includes(p==='instagram-discovery'?'instagram':p));
      }
    }
    return copy;
  }).filter(t=>!Object.values(t.inputSchema.properties || {}).some(p=>p.enum && !p.enum.length || p.items?.enum && !p.items.enum.length));
}

module.exports={createServerTools,mcpResult,toolFeature,toolsForEdition,apiQuery,requiredString,projectKnowledgePath,documentPath};
