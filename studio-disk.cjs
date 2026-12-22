'use strict';
const fs = require('node:fs/promises');
const {constants} = require('node:fs');
const path = require('node:path');
const http = require('node:http');

async function createDiskHelper(directoryPath, appOrigin, port = 4816, hooks = {}) {
  const directory = await fs.realpath(directoryPath);
  if (!(await fs.stat(directory)).isDirectory()) throw Error('Choose a recordings directory.');
  const origin = new URL(appOrigin).origin;
  if (!origin.startsWith('https://') && !/^http:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?$/.test(origin)) throw Error('A secure application origin is required.');
  let windowStart = Date.now(), count = 0;
  const server = http.createServer(async (req, res) => {
    const end = (status, data) => {res.writeHead(status, {'Content-Type': 'application/json', 'Cache-Control': 'no-store'}); res.end(JSON.stringify(data));};
    // Exact Host and Origin prevent DNS rebinding and cross-site filesystem probing.
    if (req.headers.host !== `127.0.0.1:${server.address().port}` || req.headers.origin !== origin) return end(403, {error: 'origin_denied'});
    res.setHeader('Access-Control-Allow-Origin', origin); res.setHeader('Vary', 'Origin');
    if (req.url !== '/disk-space' && !(req.url === '/clip-status' && hooks.clipStatus) && !(req.url === '/clip-storage' && hooks.clipStorage) && !(req.url === '/video-clips' && hooks.videoClips)) return end(404, {error: 'not_found'});
    if (req.method === 'OPTIONS') {
      res.setHeader('Access-Control-Allow-Methods', 'POST');res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
      res.setHeader('Access-Control-Allow-Private-Network', 'true'); return end(204, null);
    }
    if (req.method !== 'POST' || !/^application\/json(?:;|$)/.test(req.headers['content-type'] || '')) return end(400, {error: 'json_post_required'});
    if (Date.now() - windowStart > 60000) {windowStart = Date.now(); count = 0;}
    if (++count > 30) return end(429, {error: 'rate_limit'});
    try {
      let raw = '';for await (const chunk of req) {raw += chunk;if (raw.length > 4096) throw Error('invalid_request');}
      const body = JSON.parse(raw);
      const storage=req.url==='/clip-storage',video=req.url==='/video-clips';
      if (Object.keys(body).some(k => !(video?['nonce','action','requestId','filePath','title','speakerName','platformAccountId','language','style','sync']:storage?['nonce','action','folderPath']:['nonce']).includes(k)) || !/^[0-9a-f]{64}$/.test(body.nonce || '')) throw Error('invalid_request');
      if(video&&!['choose','start','status'].includes(body.action))throw Error('invalid_request');
      if(storage&&(!['get','set','choose','open'].includes(body.action)||body.action==='set'&&(!Object.hasOwn(body,'folderPath')||body.folderPath!==null&&(typeof body.folderPath!=='string'||body.folderPath.length>1500))||body.action!=='set'&&Object.hasOwn(body,'folderPath')))throw Error('invalid_request');
      const file = await fs.open(path.join(directory, `.studio-disk-${body.nonce}.json`), constants.O_RDONLY | constants.O_NOFOLLOW);
      let proof;
      try {const stat = await file.stat();if (!stat.isFile() || stat.size > 512) throw Error('folder_proof_required');proof = JSON.parse(await file.readFile('utf8'));} finally {await file.close();}
      if (proof.nonce !== body.nonce || !Number.isFinite(proof.issuedAt) || Math.abs(Date.now() - proof.issuedAt) > 60000) throw Error('folder_proof_required');
      if(video){try{return end(200,await hooks.videoClips(body));}catch(error){return end(400,{error:'video_clips_failed',message:error.message});}}
      if(storage){try{return end(200,await hooks.clipStorage(body));}catch(error){return end(400,{error:'clip_storage_failed',message:error.message});}}
      if(req.url==='/clip-status')return end(200,hooks.clipStatus());
      const stat = await fs.statfs(directory, {bigint: true});
      end(200, {freeBytes: Number(stat.bavail * stat.bsize), totalBytes: Number(stat.blocks * stat.bsize), measuredAt: Date.now(), folderName: path.basename(directory)});
    } catch {end(400, {error: 'folder_proof_required', message: 'Choose the same folder in Studio and the local disk helper.'});}
  });
  await new Promise((resolve, reject) => {server.once('error', reject);server.listen(port, '127.0.0.1', resolve);});
  return server;
}
module.exports = {createDiskHelper};
