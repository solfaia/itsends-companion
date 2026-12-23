'use strict';
// What this AI may do in itsends, in plain words, and the one link where the person changes it. Only the person can: the
// server takes new permissions from a signed-in person, never from a key. The link opens this AI in Connections and
// shows what it asks for; nothing changes before the person presses Allow (frontend/src/ai-request.js).
const WORDS={'content:read':'see your files and projects','content:write':'create and save content','schedule:read':'see the calendar','schedule:write':'plan posts','approvals:write':'approve posts','publish:execute':'publish posts','connections:read':'see the connected accounts','connections:admin':'connect or change accounts','analytics:read':'read the stats','activity:read':'read the activity','comments:read':'read comments','comments:reply':'reply to comments','messages:read':'read private messages','messages:reply':'answer private messages','telegram:read':'read Telegram','telegram:send':'send to Telegram'};
const PLAN=['content:write','schedule:write'],ALONE=['approvals:write','publish:execute'];
const lacks=(scopes,list)=>list.filter(s=>!(scopes||[]).includes(s));
/** Everything the same job needs, so the person is asked once and not after every step. Nothing beyond that job. */
function askFor(scopes,missing){
 const job=missing.includes('schedule:write')||missing.some(s=>ALONE.includes(s))?[...PLAN,...ALONE]:[];
 return [...new Set([...missing,...lacks(scopes,job)])].filter(s=>s!=='connections:admin');
}
/** `page` is the address the server gave for this AI (connector.permissionsUrl), or only the Connections page. */
const linkFor=(page,ask)=>ask.length&&page.includes('?ai=')?page+'&allow='+ask.join(','):page;
/** Connecting an account is always the person's own step, so that link opens Connections and no permission window. */
const connectPage=page=>page.split('?')[0],CONNECT='Tell the person in one or two short sentences, in their language, which account to connect, and give them permissionsUrl as a link. This app can’t do that step. When they say it is done, read list_social_connections.';
const permissionsPage=(site,id)=>site+'/app#connections'+(id?'?ai='+encodeURIComponent(id):'');
const NEXT='Tell the person in one or two short sentences, in their language, what is missing, and give them permissionsUrl as a link. Only they can change it, so look for no other way. When they say it is done, repeat the same call.';
/** What is missing, for the AI and the person. */
function missingPermission(missing,{scopes=[],page}){
 const ask=askFor(scopes,missing),connect=missing.includes('connections:admin'),permissionsUrl=ask.length?linkFor(page,ask):connectPage(page),words=missing.map(s=>(WORDS[s]||'do this').replace('your','their'));
 const said='The person has not allowed this app to '+(words.length?words.join(' or to '):'do this')+'. ';
 const how=connect?'They can connect an account themselves at '+connectPage(page)+', also on a phone.'
  :'They can switch it on at '+permissionsUrl+' with one press, also on a phone'+(ask.includes('publish:execute')?'. There they choose: posts go out by themselves, or each one waits for their yes':'')+'. Nothing has to be installed or restarted.';
 return {error:'connector_scope_required',requiredScope:missing[0]||null,missingScopes:missing,permissionsUrl,message:said+how,next:ask.length?NEXT:CONNECT};
}
/** For the status answer: may this AI post, and if not, where the person changes that. */
function access(status){
 const scopes=status.connector?.scopes||[],page=pageOf(status),no=lacks(scopes,PLAN),wait=lacks(scopes,ALONE);
 if(no.length)return {posting:'not allowed',...pick(missingPermission(no,{scopes,page}))};
 if(wait.length)return {posting:'each post waits for the person’s yes',note:'That may be their choice, so don’t push. If they want posts to go out by themselves, they change it at permissionsUrl.',permissionsUrl:linkFor(page,askFor(scopes,wait))};
 return {posting:'posts go out by themselves',permissionsUrl:page};
}
const pick=({missingScopes,permissionsUrl,message})=>({missingScopes,permissionsUrl,message});
const pageOf=status=>status.connector?.permissionsUrl||permissionsPage((status.edition?.appOrigin||'https://itsends.app').replace(/\/$/,''));
/** Stops a local tool with the same answer the server gives. Names everything that is missing, not only the first. */
function requireScopes(status,needed){
 const scopes=status.connector?.scopes||[],missing=lacks(scopes,needed);if(!missing.length)return;
 const data=missingPermission(missing,{scopes,page:pageOf(status)});throw Object.assign(Error(data.message),{statusCode:403,data});
}
module.exports={WORDS,PLAN,ALONE,permissionsPage,missingPermission,access,requireScopes};
