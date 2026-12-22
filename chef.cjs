'use strict';
// Chef page v2: the resources and links a chef hands out on itsends.app/@handle.
// Everything here is public once saved, so writes need the user's yes (userConfirmed true), on the server and here.
const routes={list_chef_resources:1,save_chef_resource:1,remove_chef_resource:1,set_chef_links:1,set_chef_look:1};
const yes={type:'boolean',const:true,description:'true only after the user saw exactly what will be public and said yes.'};
const rid={type:'string',pattern:'^cres_\\w{6,40}$',description:'The resource id from list_chef_resources.'};
function tools(tool){return [
 tool('list_chef_resources','The user\'s chef-page resources (PDFs, skill files, pictures, videos or their Market recipes) with each one\'s public link (itsends.app/@handle?get=slug: the page opens with that resource first, one tap to get it, no sign-up), whether it is listed on the page or link-only, and opens/gets counts. Also candidates: files from Media of an allowed type and the user\'s Market recipes that can be added. content:read.',{},[]),
 tool('save_chef_resource','Add a resource to the user\'s public chef page, or change one (pass resourceId). A file: assetId of a PDF, text/markdown, zip, JSON, picture, MP4/MOV or MP3 already in Media (upload_local_asset first). A recipe: recipeId (or @chef/slug) of one of their own Market recipes. title (2–80) and promise (one line, up to 160) are public and may not hold links or emails. listed false keeps it off the page: only the link opens it (the slug gets a random part). Returns pageUrl to send in DMs, a bio or a comment-to-DM rule. Public: show the user the title, line and file, then pass userConfirmed true. content:write.',
  {resourceId:rid,assetId:{type:'string',maxLength:80},recipeId:{type:'string',maxLength:90},title:{type:'string',maxLength:80},promise:{type:'string',maxLength:160},listed:{type:'boolean'},userConfirmed:yes},['userConfirmed']),
 tool('remove_chef_resource','Take a resource off the user\'s chef page after they said yes; its link stops working. The file stays in Media. content:write.',{resourceId:rid,userConfirmed:yes},['resourceId','userConfirmed']),
 tool('set_chef_links','Replace the link-in-bio list on the user\'s chef page (up to 12, in this order; an empty list removes all): label (up to 40) and an https link, kind link, course, product, video or newsletter. Public: show the user the list and pass userConfirmed true. content:write.',
  {links:{type:'array',maxItems:12,items:{type:'object',properties:{label:{type:'string',maxLength:40},url:{type:'string',maxLength:500},kind:{enum:['link','course','product','video','newsletter']}},required:['label','url']}},userConfirmed:yes},['links','userConfirmed']),
 tool('set_chef_look','The look of the user\'s public chef page at itsends.app/@handle: a palette (ember, coral, berry, plum, ocean, mint, lime, sun; null goes back to the default), or a custom accent like #ff8a3d (lightened if needed so button text stays readable; the reply says so), an about text (up to 600 characters, line breaks kept), a profile picture and a banner. Pictures come from the user\'s Media: pass avatarAssetId or bannerAssetId (PNG, JPEG or WebP; avatar up to 1 MB, banner up to 3 MB, ideally 2400 px wide); null removes one. bannerFocus {x, y} in percent is the spot phones and desktops crop around. Call with no arguments to read the look and the palettes. Public: show the user what changes and pass userConfirmed true. The 3D medallion, mascot and layout stay; colours only tint buttons, rings and glows. content:write.',
  {palette:{type:['string','null']},accent:{type:['string','null'],pattern:'^#[0-9a-fA-F]{6}$'},about:{type:['string','null'],maxLength:600},avatarAssetId:{type:['string','null']},bannerAssetId:{type:['string','null']},bannerFocus:{type:'object',properties:{x:{type:'number'},y:{type:'number'}}},userConfirmed:yes})
];}
async function call(config,name,input,request){
 const ask=what=>{if(input.userConfirmed!==true)throw new Error(`The chef page is public: ${what} first, then call again with userConfirmed true.`);};
 if(name==='list_chef_resources')return request(config,'GET','/api/connector/chef/resources');
 if(name==='save_chef_resource'){ask('show the user the title, the one line and the file or recipe, and ask');const {resourceId,...body}=input;
  return resourceId?request(config,'PUT','/api/connector/chef/resources/'+encodeURIComponent(resourceId),body):request(config,'POST','/api/connector/chef/resources',body);}
 if(name==='remove_chef_resource'){ask('ask the user before removing it (its link stops working)');return request(config,'DELETE','/api/connector/chef/resources/'+encodeURIComponent(input.resourceId));}
 if(name==='set_chef_links'){ask('show the user the list of links and ask');return request(config,'PUT','/api/connector/chef/links',{links:input.links,userConfirmed:true});}
 if(name==='set_chef_look'){const keys=['palette','accent','about','avatarAssetId','bannerAssetId','bannerFocus'],b={};for(const k of keys)if(input[k]!==undefined)b[k]=input[k];
  if(!Object.keys(b).length)return request(config,'GET','/api/connector/chef/look');
  ask('show the user the new look (colours, about text, pictures) and ask');
  const {avatarAssetId,bannerAssetId,...rest}=b;if(avatarAssetId===null)rest.avatar=null;else if(avatarAssetId!==undefined)rest.avatarAssetId=avatarAssetId;
  if(bannerAssetId===null)rest.banner=null;else if(bannerAssetId!==undefined)rest.bannerAssetId=bannerAssetId;
  return request(config,'PUT','/api/connector/chef/look',{...rest,userConfirmed:true});}
 throw new Error('Unknown chef page tool');
}
module.exports={routes,tools,call};
