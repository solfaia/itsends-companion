'use strict';
// What the Calendar says about the posts of a clip folder. The folder only remembers what was planned; since then the
// person may have moved, cancelled, approved or switched on a post, so every answer is read from the Calendar.
const {readCalendar}=require('./clip-sync.cjs');
const DAY=86400000,ENDED=['cancelled','rejected','archived'],OUT=['published','completed'];
/** In the Calendar, or known to be there already. Everything else is only a wish that did not arrive. */
const settled=post=>Boolean(post?.scheduleId||post?.done);
/** Goes out at its time without anybody doing anything. */
const goesOut=(post,row)=>!row?post.goesOutByItself===true:row.status==='planned'&&(row.autoPublish?['waiting','retry','processing'].includes(row.autoPublish.state):row.automaticPosting?row.automaticPosting.enabled===true&&!row.automaticPosting.requiresReview:post.goesOutByItself===true);
const alreadyOut=row=>OUT.includes(row?.status),cancelled=row=>ENDED.includes(row?.status);

/** `state` is WORK/calendar.json. One instance follows its posts for one call. */
function follow({state,save=()=>{},api,now}){
 const live=new Map(),couldNotHold=[],heldNow=[],otherText=new Set(),of=numbers=>numbers.flatMap(number=>Object.entries(state.clips[number]?.posts||{}).map(([platform,post])=>({number,platform,post})));
 const everywhere=()=>Object.keys(state.clips),rowOf=post=>live.get(post?.scheduleId);
 /**
  * Reads where the posts are now. An answer that got lost is found by its video and account, also when the person has
  * moved that post since. What is not in the Calendar never arrived, and today's wishes count for it.
  */
 async function look(numbers=everywhere(),{rows,single=true}={}){
  const posts=of(numbers);if(!posts.length)return;
  rows=rows||await readCalendar(api.calendar,now,{from:firstDay(state,now)});
  const byId=new Map(rows.map(r=>[r.id,r])),known=new Set([...of(everywhere()).map(p=>p.post.scheduleId),...Object.values(state.clips).flatMap(e=>Array.isArray(e.past)?e.past:[])].filter(Boolean));
  for(const {number,post} of posts){
   if(post.scheduleId){
    const row=byId.get(post.scheduleId)||(single&&api.entry?await api.entry(post.scheduleId).catch(error=>{if(error.statusCode===404)return {id:post.scheduleId,status:'archived'};throw error;}):undefined);
    if(row)live.set(post.scheduleId,row);continue;
   }
   if(!post.sent&&!post.done)continue;
   const same=rows.filter(r=>r.platform_account_id===post.body.platformAccountId&&!known.has(r.id)&&(r.asset_id?r.asset_id===post.body.assetId:Date.parse(r.scheduled_for)===Date.parse(post.body.scheduledFor))),there=same.filter(r=>!cancelled(r)),row=there.find(r=>Date.parse(r.scheduled_for)===Date.parse(post.body.scheduledFor))||there[0]||same[0];
   if(row){
    // The Calendar keeps the text it got first, and that one goes out. When it is another one, the answer says so.
    const said=api.entry?await api.entry(row.id).then(r=>r?.caption,()=>undefined):undefined;
    if(typeof said==='string'?said.trim()!==post.body.caption.trim():post.done)otherText.add(number);
    if(typeof said==='string')post.body.caption=said;
    post.scheduleId=row.id;known.add(row.id);live.set(row.id,row);for(const key of ['sent','done','problem'])delete post[key];
   }
   else delete post.sent;
  }
  save();
 }
 /** "Wait for my yes" for every post these clips have. Saved first, so an interrupted computer finishes it next time. */
 function wantHold(numbers){for(const {post} of of(numbers))if(settled(post)||post.sent)post.toHold=true;save();}
 /** The person now says that these posts may go out: a hold that did not get through earlier no longer counts. */
 function dropHold(numbers){for(const {post} of of(numbers))delete post.toHold;save();}
 async function hold(numbers=everywhere()){
  for(const {number,platform,post} of of(numbers)){
   if(!post.toHold)continue;
   const row=rowOf(post),before=couldNotHold.findIndex(c=>c.clip===number&&c.platform===platform),tell=why=>couldNotHold.push({clip:number,platform,account:post.account,...(post.scheduleId?{scheduleId:post.scheduleId}:{}),why});
   if(before>=0)couldNotHold.splice(before,1);
   if(!post.scheduleId){if(settled(post)||post.sent)tell('It is in the Calendar from an earlier try, but itsends can’t tell which one it is. Hold it there.');else delete post.toHold;continue;}
   if(cancelled(row)||row?.status==='planned'&&row.automaticPosting?.enabled===false){delete post.toHold;post.goesOutByItself=false;continue;}
   if(alreadyOut(row)||row?.status==='publishing'){delete post.toHold;tell(alreadyOut(row)?'It is already out.':'It is going out right now.');continue;}
   if(row&&row.status!=='planned'){delete post.toHold;tell('Its last try did not finish ('+row.status+'), so there is nothing to hold. Look at it in the Calendar.');continue;}
   try{
    await api.hold(post.scheduleId);post.goesOutByItself=false;delete post.toHold;heldNow.push({clip:number,platform});
    if(row)live.set(row.id,{...row,approval_status:'required',automaticPosting:{enabled:false,requiresReview:true},autoPublish:{state:'blocked',reason:'post_paused'}});
   }catch(error){const gone=error.data?.error==='publishing_started_or_post_not_planned';if(gone)delete post.toHold;tell(gone?'It no longer waits for its time: it is out, going out right now, or stopped with a problem. Look at it in the Calendar.':String(error.message).slice(0,200));}
  }
  save();
 }
 /** What a call that then stopped has to say about the hold, so nobody thinks nothing happened. */
 function heldSoFar(numbers){
  const held=of(numbers).filter(({post})=>post.scheduleId&&!goesOut(post,rowOf(post))&&!cancelled(rowOf(post))&&!alreadyOut(rowOf(post))).length;
  return [held?held+(held>1?' planned posts of these clips wait':' planned post of these clips waits')+' for the person’s yes.':'',couldNotHold.length?'Tell the person first: these could not be held: '+couldNotHold.map(c=>'clip '+c.clip+' on '+c.platform+' ('+c.why+')').join('; ')+'.':''].filter(Boolean).join(' ');
 }
 return {look,wantHold,dropHold,hold,heldSoFar,couldNotHold,heldNow,otherText,rowOf};
}
/** From where the Calendar has to be read to see all posts of this folder. */
const firstDay=(state,now)=>Math.min(now,...Object.values(state.clips).flatMap(e=>Object.values(e.posts).map(p=>Date.parse(p.body.scheduledFor))).filter(Number.isFinite))-DAY;
module.exports={follow,firstDay,settled,goesOut,alreadyOut,cancelled};
