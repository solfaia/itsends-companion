'use strict';
// Common studio role checks run before transfer in the companion and before
// reservation in the Worker. A finished export can have the same codec as a raw take.
const localRole=/^(?:raw(?:_(?:track|footage|recording|video|audio|source))?|(?:source|camera|original|guest|host)_(?:audio|video|track|recording|footage)|source_media|guest_local_recording|raw_material|proxy|scratch|intermediate|temporary_render|render_cache|edit_proxy)$/;
const rawName=/^(?:(?:camera|microphone|source_audio|source_video|screen|system_audio|guest[-_][\w-]+)\.webm|(?:raw|proxy|scratch|temporary[-_]render)[_-].*\.(?:webm|mp4|mov|mkv|wav|m4a|mp3))$/i;
function localOnly({kind,role,source,fileName,metadata:m={}},filePath='') {
  const values=[kind,role,source,m?.kind,m?.role,m?.source,m?.mediaRole,m?.trackRole,m?.stage];
  if (m?.raw===true || m?.temporary===true || m?.proxy===true ||
      values.some(v=>typeof v==='string' && localRole.test(v.trim().toLowerCase().replace(/[- ]+/g,'_')))) return true;
  if ([fileName,m?.originalName,filePath].some(n=>typeof n==='string' && rawName.test(n.split(/[\\/]/).pop()))) return true;
  // Studio stores split tracks and unedited exports inside recording_<takeId>.
  return /(?:^|[\\/ ]+)recording_[\w-]+[\\/](?:(?:tracks|guest-originals|guest-copies|proxies|scratch)[\\/]|(?:[^\\/]+\.(?:webm|wav|m4a)|session\.json)$)/i.test(filePath);
}
module.exports={localOnly};
