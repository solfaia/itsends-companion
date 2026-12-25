#!/usr/bin/env node
'use strict';
// The speech tools use Microsoft's onnxruntime and Hugging Face's library. Both send usage data unless this is set before
// they load. Every program the companion starts inherits it; the Python files set it again for themselves.
process.env.ORT_DISABLE_TELEMETRY = '1'; process.env.HF_HUB_DISABLE_TELEMETRY = '1';

/**
 * itsends companion - CLI and MCP server. Open source, Apache-2.0.
 *
 * Adapted from the Apache-2.0 SocialAIA Agent Connector architecture:
 * https://github.com/solfaia/socialaia-agent-connector
 *
 * Security boundaries:
 * - zero runtime dependencies and no install scripts;
 * - the connector key is sent only to the configured Content Machine API;
 * - stdout is JSON-RPC only in MCP mode;
 * - local files use mode 0600 and audit logs redact secret-shaped fields.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const https = require('https');
const readline = require('readline');
const { spawnSync } = require('child_process');
const {createHash}=require('node:crypto');
const {buildTools}=require('./tool-list.cjs');
const {requireScopes}=require('./permissions.cjs');
const workspaceMark=tenantId=>require('./clip-calendar.cjs').workspaceMark(tenantId);
const {createServerTools,mcpResult,toolFeature,toolsForEdition,apiQuery,requiredString,projectKnowledgePath,documentPath}=require('./server-tools.cjs');

const VERSION = require('./package.json').version;
// Cloud computers (docs/CUSTOMER_CLOUD.md): use the provider's internet proxy when there is one; otherwise a no-op.
const cloudProxy = require('./proxy.cjs');
cloudProxy.install();
const cloud = require('./cloud.cjs');
// ITSENDS_KEY is the short name people see when they add the key to a cloud environment's secrets.
if (process.env.ITSENDS_KEY && !process.env.CONTENT_MACHINE_API_KEY) process.env.CONTENT_MACHINE_API_KEY = process.env.ITSENDS_KEY.trim();
// The MCP tool being run, so the API can label each request in the workspace activity log (a name only, never arguments).
const toolContext = new (require('node:async_hooks').AsyncLocalStorage)();
const EDITION_DEFAULTS = require('./edition-defaults.json');
const LEGACY_ITSENDS_API = 'https://api.content.solfaia.com';
const ITSENDS_COMPANION_API = 'https://api.itsends.app';
const DEFAULT_API_URL = EDITION_DEFAULTS.id === 'solfaia' && EDITION_DEFAULTS.apiOrigin === LEGACY_ITSENDS_API
  ? ITSENDS_COMPANION_API : EDITION_DEFAULTS.apiOrigin;
const NEW_CONFIG_DIR = path.join(os.homedir(), EDITION_DEFAULTS.connectorConfigDir);
const LEGACY_CONFIG_DIR = path.join(os.homedir(), '.solfaia-content-machine');
// Keep existing profiles and companion settings together. A fresh install uses .itsends.
const CONFIG_DIR = EDITION_DEFAULTS.connectorConfigDir === '.itsends' &&
  !fs.existsSync(NEW_CONFIG_DIR) && fs.existsSync(LEGACY_CONFIG_DIR) ? LEGACY_CONFIG_DIR : NEW_CONFIG_DIR;
const CONFIG_PATH = path.join(CONFIG_DIR, 'config.json');
const SESSION_LOG_PATH = path.join(CONFIG_DIR, 'connector-events.jsonl');
const GUIDE_PATH = path.join(__dirname, 'AGENT_GUIDE.md');
const CLAUDE_DESKTOP_CONFIG_PATH = path.join(os.homedir(), 'Library', 'Application Support', 'Claude', 'claude_desktop_config.json');
const KEY_PATTERN = /^scm_agent_[0-9a-f]{64}$/;
const REQUEST_TIMEOUT_MS = 20000;
const UPLOAD_TIMEOUT_MS = 120000;
const MAX_LOCAL_UPLOAD_BYTES = 50 * 1024 * 1024;
const LOCAL_UPLOAD_CHUNK_BYTES = 5 * 1024 * 1024;
const MAX_LOCAL_CHUNKED_UPLOAD_BYTES = LOCAL_UPLOAD_CHUNK_BYTES * 1000;
const MAX_LOCAL_MEDIA_FILES = 500;
const MAX_LOCAL_TEXT_BYTES = 1024 * 1024;
const RETRY_DELAYS_MS = [2000, 4000, 6000];

function profileName(flags = {}) {
  const value = String(flags.profile || 'default').trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9_-]{0,31}$/.test(value)) throw new Error('Profile must use 1-32 lowercase letters, numbers, underscores, or hyphens.');
  return value;
}

function configPathForProfile(profile) {
  return profile === 'default' ? CONFIG_PATH : path.join(CONFIG_DIR, `config.${profile}.json`);
}

function readConfigFile(profile = 'default') {
  try {
    return JSON.parse(fs.readFileSync(configPathForProfile(profile), 'utf8'));
  } catch {
    return {};
  }
}

function saveConfigFile(config, profile = 'default') {
  fs.mkdirSync(CONFIG_DIR, { recursive: true, mode: 0o700 });
  const configPath = configPathForProfile(profile);
  fs.writeFileSync(configPath, JSON.stringify(config, null, 2) + '\n', { mode: 0o600 });
  try { fs.chmodSync(configPath, 0o600); } catch {}
}

function redact(value, key = '') {
  if (key === 'projectContext') return {omitted:'private_project_context'};
  if (/key|secret|token|password|authorization|inviteLink/i.test(key)) return '[REDACTED]';
  if (Array.isArray(value)) return value.map((item) => redact(item));
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([childKey, childValue]) => [childKey, redact(childValue, childKey)]));
  }
  if (typeof value === 'string' && (value.includes('scm_agent_') || /#invite=/.test(value) || /[?&](?:token|key|signature)=/i.test(value))) return '[REDACTED]';
  return value;
}

function auditEvent(event) {
  if(String(event.path||'').startsWith('/api/connector/launch-waitlist'))return {...event,response:{omitted:'private_launch_waitlist'},path:event.path.split('?')[0]};
  if(String(event.path||'').startsWith('/api/connector/value-workflows/')||String(event.path||'').startsWith('/api/connector/instagram/discovery/')||String(event.path||'').startsWith('/api/connector/content-projects')||String(event.path||'').startsWith('/api/connector/intelligence/')){const {body,response,...metadata}=event;return {...metadata,path:event.path.split('?')[0],response:{omitted:'private_project_memory'}};}
  if (!String(event.path || '').startsWith('/api/connector/instagram/hub/') && !String(event.path || '').startsWith('/api/connector/x/posts') && !String(event.path || '').startsWith('/api/connector/instagram/comment-dm/')) return event;
  // Inbox text and reviewed reply drafts belong in the authorized tool result,
  // never in the connector's longer-lived diagnostic log.
  const { response, body, ...metadata } = event;
  return { ...metadata, path: event.path.split('?')[0], ...(response ? { response: { omitted: 'instagram_engagement_data' } } : {}) };
}

function appendSessionEvent(event) {
  try {
    fs.mkdirSync(CONFIG_DIR, { recursive: true, mode: 0o700 });
    try {
      if (fs.statSync(SESSION_LOG_PATH).size > 5 * 1024 * 1024) fs.renameSync(SESSION_LOG_PATH, `${SESSION_LOG_PATH}.1`);
    } catch {}
    fs.appendFileSync(SESSION_LOG_PATH, `${JSON.stringify(redact({ at: new Date().toISOString(), ...auditEvent(event) }))}\n`, { mode: 0o600 });
    try { fs.chmodSync(SESSION_LOG_PATH, 0o600); } catch {}
  } catch {}
}

function parseArgs(argv) {
  const flags = { _: [] };
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index];
    if (!value.startsWith('--')) {
      flags._.push(value);
      continue;
    }
    const [rawKey, inlineValue] = value.slice(2).split(/=(.*)/s);
    if (inlineValue !== undefined) {
      flags[rawKey] = inlineValue;
    } else if (argv[index + 1] && !argv[index + 1].startsWith('--')) {
      flags[rawKey] = argv[index + 1];
      index += 1;
    } else {
      flags[rawKey] = true;
    }
  }
  return flags;
}

function validateApiUrl(value) {
  const parsed = new URL(value);
  const local = ['localhost', '127.0.0.1', '::1'].includes(parsed.hostname);
  if (parsed.protocol !== 'https:' && !(local && parsed.protocol === 'http:')) {
    throw new Error('API URL must use HTTPS, except localhost development.');
  }
  parsed.pathname = parsed.pathname.replace(/\/+$/, '');
  parsed.search = '';
  parsed.hash = '';
  return parsed.toString().replace(/\/$/, '');
}

// Saved connector profiles (names only): config.json is "default", config.<name>.json is <name>. A profile counts
// when its file holds a key. Newest first, so the connector you set up last (for Claude or Codex) is used by default.
function savedProfiles() {
  let names = [];
  try { names = fs.readdirSync(CONFIG_DIR).map(f => f === 'config.json' ? 'default' : (f.match(/^config\.([a-z0-9][a-z0-9_-]{0,31})\.json$/) || [])[1]).filter(Boolean); } catch { return []; }
  return names.map(name => { let ok = false, at = 0; try { ok = KEY_PATTERN.test(readConfigFile(name).apiKey || ''); at = fs.statSync(configPathForProfile(name)).mtimeMs; } catch {} return {name, ok, at}; })
    .filter(p => p.ok).sort((a, b) => b.at - a.at).map(p => p.name);
}

function resolveConfig(flags = {}) {
  // Without --profile, use your existing connector (env CONTENT_MACHINE_PROFILE, else the newest saved one).
  let profile;
  if (flags.profile) profile = profileName(flags);
  else if (process.env.CONTENT_MACHINE_PROFILE) profile = profileName({profile: process.env.CONTENT_MACHINE_PROFILE});
  else { const saved = savedProfiles(); profile = saved.includes('default') ? 'default' : saved[0] || 'default'; if (profile !== 'default' && !process.env.CONTENT_MACHINE_API_KEY) process.stderr.write(`Using your existing connector "${profile}". Add --profile NAME to choose another${saved.length > 1 ? ' (' + saved.join(', ') + ')' : ''}.\n`); }
  if (flags.profile && !process.env.CONTENT_MACHINE_API_KEY && !KEY_PATTERN.test(readConfigFile(profile).apiKey || '')) {
    const saved = savedProfiles();
    if (saved.length) throw new Error(`No connector called "${profile}". Your connectors: ${saved.join(', ')}. Run the command again with --profile ${saved[0]}, or leave --profile out to use it automatically.`);
  }
  const file = readConfigFile(profile);
  const apiUrl = flags['api-url'] || process.env.CONTENT_MACHINE_API_URL || file.apiUrl || DEFAULT_API_URL;
  const apiKey = process.env.CONTENT_MACHINE_API_KEY || file.apiKey || '';
  return {
    apiKey,
    apiUrl: validateApiUrl(apiUrl),
    profile,
    signIn: signInMode(apiKey)
  };
}

// 'key': this computer holds the key. 'environment': the customer's cloud provider adds it on the way out, so the
// companion holds nothing (Claude Code) or only a stand-in value (Codex, Grok). Only a computer prepared with
// cloud-setup uses that mode; anywhere else a missing or malformed key stays an error, as before.
function signInMode(apiKey) {
  if (KEY_PATTERN.test(apiKey)) return 'key';
  return cloud.active(CONFIG_DIR) && /^[\x21-\x7e]{0,512}$/.test(apiKey) ? 'environment' : 'none';
}

function signedIn(config) { return KEY_PATTERN.test(config.apiKey || '') || config.signIn === 'environment'; }

function authorization(config) { return config.apiKey ? { Authorization: `Bearer ${config.apiKey}` } : {}; }

// One plain sentence instead of an HTTP code when a cloud computer is blocked or has no working key.
function cloudRequestError(config, status, headers) {
  if (cloudProxy.deniedBy(headers)) return cloudProxy.blockedError(new URL(config.apiUrl).hostname);
  if (status !== 401 || !cloud.active(CONFIG_DIR)) return null;
  const error = new Error(`itsends did not accept this computer's sign-in: no key arrived, or the key was removed or has expired. ${cloud.signInHelp(cloud.provider(CONFIG_DIR))}`);
  error.statusCode = 401;
  return error;
}

async function withTransientRetries(operation, context = {}) {
  let lastError;
  for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt += 1) {
    try {
      return await operation(attempt + 1);
    } catch (error) {
      lastError = error;
      if (!isRetryableError(error) || attempt >= RETRY_DELAYS_MS.length) throw error;
      const delayMs = RETRY_DELAYS_MS[attempt];
      appendSessionEvent({ kind: 'api.retry', path: context.path || null, method: context.method || null, attempt: attempt + 1, delayMs, status: error.statusCode || null });
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  throw lastError;
}

function isRetryableError(error) {
  const status = Number(error?.statusCode || 0);
  if (status >= 500 && status <= 599) return true;
  if (status >= 400 && status <= 499) return false;
  return ['ECONNRESET', 'ECONNREFUSED', 'EPIPE', 'ETIMEDOUT', 'EAI_AGAIN', 'UND_ERR_CONNECT_TIMEOUT'].includes(error?.code)
    || error?.name === 'AbortError'
    || /timed out|fetch failed|socket hang up/i.test(String(error?.message || ''));
}

// Voice only takes (round 21): what the local transcription needs from itsends: the guest's own copy (by room) and
// its signed download link. The finished text goes to the meeting library (voice-only-takes.cjs IMPORT_TARGET).
function voiceApi(config) {
  return {apiOrigin: config.apiUrl, guestRecordings: roomId => apiRequest(config, 'GET', '/api/connector/studio/interview/rooms/' + encodeURIComponent(roomId) + '/guest-recordings'), assets: () => apiRequest(config, 'GET', '/api/connector/assets/all'), apiRequest: (method, apiPath, body) => apiRequest(config, method, apiPath, body)};
}
function apiRequest(config, method, apiPath, body) {
  return withTransientRetries(() => apiRequestOnce(config, method, apiPath, body), { method, path: apiPath });
}

function apiRequestOnce(config, method, apiPath, body) {
  return new Promise((resolve, reject) => {
    const base = new URL(config.apiUrl);
    const target = new URL(apiPath, `${base.toString().replace(/\/$/, '')}/`);
    if (target.origin !== base.origin) return reject(new Error('Refusing to send connector credentials outside the configured API origin.'));
    const client = target.protocol === 'https:' ? https : http;
    const payload = body === undefined ? null : JSON.stringify(body);
    const request = client.request({
      hostname: target.hostname,
      port: target.port,
      path: `${target.pathname}${target.search}`,
      method,
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        'User-Agent': `${EDITION_DEFAULTS.connectorName}-connector/${VERSION}`,
        ...(toolContext.getStore()?.tool ? { 'X-Itsends-Tool': toolContext.getStore().tool } : {}),
        ...kitchen.headers(),
        ...authorization(config),
        ...(payload ? { 'Content-Length': Buffer.byteLength(payload) } : {})
      }
    }, (response) => {
      let data = '';
      response.setEncoding('utf8');
      response.on('data', (chunk) => { data += chunk; });
      response.on('end', () => {
        let parsed = {};
        try { parsed = data ? JSON.parse(data) : {}; } catch { parsed = { raw: data.slice(0, 4000) }; }
        if (response.statusCode >= 200 && response.statusCode < 300) {
          appendSessionEvent({ kind: 'api.response', method, path: apiPath, status: response.statusCode, response: parsed?.source==='studio_camera_snapshot'?(({data,...metadata})=>metadata)(parsed):parsed });
          resolve(parsed);
          return;
        }
        const error = cloudRequestError(config, response.statusCode, response.headers) || new Error(parsed.message || parsed.error || `HTTP ${response.statusCode}`);
        error.statusCode ||= response.statusCode;
        error.data = parsed;
        appendSessionEvent({ kind: 'api.error', method, path: apiPath, status: response.statusCode, error: error.message });
        reject(error);
      });
    });
    request.setTimeout(REQUEST_TIMEOUT_MS, () => request.destroy(new Error(`Request timed out after ${REQUEST_TIMEOUT_MS / 1000}s`)));
    request.on('error', reject);
    if (payload) request.write(payload);
    request.end();
  });
}

function apiMultipartRequest(config, apiPath, fields, filePath) {
  return withTransientRetries(() => apiMultipartRequestOnce(config, apiPath, fields, filePath), { method: 'POST', path: apiPath });
}

async function apiMultipartRequestOnce(config, apiPath, fields, filePath) {
  const base = new URL(config.apiUrl);
  const target = new URL(apiPath, `${base.toString().replace(/\/$/, '')}/`);
  if (target.origin !== base.origin) throw new Error('Refusing to send connector credentials outside the configured API origin.');
  const resolvedPath = fs.realpathSync(requiredString(filePath, 'filePath'));
  const stat = fs.statSync(resolvedPath);
  if (!stat.isFile()) throw new Error('filePath must point to a regular file');
  if (!stat.size) throw new Error('Cannot upload an empty file');
  if (stat.size > MAX_LOCAL_UPLOAD_BYTES) throw new Error(`Local MCP uploads are limited to ${MAX_LOCAL_UPLOAD_BYTES / 1024 / 1024} MB`);
  const bytes = fs.readFileSync(resolvedPath);
  if(fields.expectedSha256!==undefined&&createHash('sha256').update(bytes).digest('hex')!==fields.expectedSha256)
    throw Error('The selected file bytes changed. Review the file and retry.');
  const form = new FormData();
  for (const [key, value] of Object.entries(fields || {})) {
    if (key === 'filePath'||key==='expectedSha256') continue;
    if (value === undefined || value === null || value === '') continue;
    form.append(key, typeof value === 'string' ? value : JSON.stringify(value));
  }
  const contentType = fields.contentType || mimeTypeForPath(resolvedPath);
  if (fields.kind === 'knowledge_reference') {
    const thumbnail = require('./reference-thumbnails.cjs').makeReferenceThumbnail(bytes, contentType, CONFIG_DIR);
    if (thumbnail) form.set('thumbnailBase64', thumbnail.toString('base64'));
  }
  form.append('file', new Blob([bytes], { type: contentType }), path.basename(resolvedPath));
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), UPLOAD_TIMEOUT_MS);
  try {
    const response = await fetch(target, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'User-Agent': `${EDITION_DEFAULTS.connectorName}-connector/${VERSION}`,
        ...(toolContext.getStore()?.tool ? { 'X-Itsends-Tool': toolContext.getStore().tool } : {}),
        ...kitchen.headers(),
        ...authorization(config)
      },
      body: form,
      signal: controller.signal
    });
    const raw = await response.text();
    let parsed = {};
    try { parsed = raw ? JSON.parse(raw) : {}; } catch { parsed = { raw: raw.slice(0, 4000) }; }
    if (!response.ok) {
      const error = new Error(parsed.message || parsed.error || `HTTP ${response.status}`);
      error.statusCode = response.status;
      error.data = parsed;
      appendSessionEvent({ kind: 'api.error', method: 'POST', path: apiPath, status: response.status, error: error.message });
      throw error;
    }
    appendSessionEvent({ kind: 'api.response', method: 'POST', path: apiPath, status: response.status, response: parsed, uploadedBytes: stat.size });
    return parsed;
  } finally {
    clearTimeout(timer);
  }
}

function apiRawRequest(config, method, apiPath, body, contentType = 'application/octet-stream') {
  return withTransientRetries(() => apiRawRequestOnce(config, method, apiPath, body, contentType), { method, path: apiPath });
}

async function apiRawRequestOnce(config, method, apiPath, body, contentType = 'application/octet-stream') {
  const base = new URL(config.apiUrl);
  const target = new URL(apiPath, `${base.toString().replace(/\/$/, '')}/`);
  if (target.origin !== base.origin) throw new Error('Refusing to send connector credentials outside the configured API origin.');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), UPLOAD_TIMEOUT_MS);
  try {
    const response = await fetch(target, {
      method,
      headers: {
        Accept: 'application/json',
        'Content-Type': contentType,
        'User-Agent': `${EDITION_DEFAULTS.connectorName}-connector/${VERSION}`,
        ...(toolContext.getStore()?.tool ? { 'X-Itsends-Tool': toolContext.getStore().tool } : {}),
        ...kitchen.headers(),
        ...authorization(config)
      },
      body,
      signal: controller.signal
    });
    const raw = await response.text();
    let parsed = {};
    try { parsed = raw ? JSON.parse(raw) : {}; } catch { parsed = { raw: raw.slice(0, 4000) }; }
    if (!response.ok) {
      const error = new Error(parsed.message || parsed.error || `HTTP ${response.status}`);
      error.statusCode = response.status;
      error.data = parsed;
      throw error;
    }
    return parsed;
  } finally {
    clearTimeout(timer);
  }
}

async function apiChunkedAssetRequest(config, fields, filePath) {
  const resolvedPath = fs.realpathSync(requiredString(filePath, 'filePath'));
  const stat = fs.statSync(resolvedPath);
  if (!stat.isFile()) throw new Error('filePath must point to a regular file');
  if (!stat.size) throw new Error('Cannot upload an empty file');
  if (stat.size > MAX_LOCAL_CHUNKED_UPLOAD_BYTES) {
    throw new Error(`Local MCP chunked uploads are limited to ${MAX_LOCAL_CHUNKED_UPLOAD_BYTES / 1024 / 1024 / 1024} GB`);
  }
  const init = await apiRequest(config, 'POST', '/api/connector/assets/chunked/init', {
    ...fields,
    fileName: path.basename(resolvedPath),
    contentType: fields.contentType || mimeTypeForPath(resolvedPath),
    sizeBytes: stat.size,
    chunkSize: LOCAL_UPLOAD_CHUNK_BYTES
  });
  const handle = fs.openSync(resolvedPath, 'r');
  try {
    for (let index = 0; index < init.totalChunks; index += 1) {
      const offset = index * init.chunkSize;
      const length = Math.min(init.chunkSize, stat.size - offset);
      const buffer = Buffer.allocUnsafe(length);
      const bytesRead = fs.readSync(handle, buffer, 0, length, offset);
      if (bytesRead !== length) throw new Error(`Could not read upload chunk ${index + 1} of ${init.totalChunks}`);
      await apiRawRequest(
        config,
        'PUT',
        `/api/connector/assets/chunked/${encodeURIComponent(init.uploadId)}/chunks/${index}`,
        buffer
      );
    }
  } finally {
    fs.closeSync(handle);
  }
  const completed = await apiRequest(
    config,
    'POST',
    `/api/connector/assets/chunked/${encodeURIComponent(init.uploadId)}/complete`,
    {}
  );
  appendSessionEvent({
    kind: 'api.response',
    method: 'POST',
    path: '/api/connector/assets/chunked/*/complete',
    status: 201,
    response: completed,
    uploadedBytes: stat.size
  });
  return completed;
}

async function uploadLocalAsset(config, input) {
  try {
  const resolvedPath = fs.realpathSync(requiredString(input.filePath, 'filePath'));
  if(require('./hosted-media.cjs').localOnly(input,resolvedPath))
    throw Error('Keep raw tracks, proxies and temporary renders on this computer. Choose a finished export.');
  const stat = fs.statSync(resolvedPath);
  if(input.expectedSha256!==undefined&&(!/^[a-f0-9]{64}$/.test(input.expectedSha256)||stat.size>MAX_LOCAL_UPLOAD_BYTES))
    throw Error('Pinned uploads require a SHA-256 checksum and a single-part local file.');
  const fields = { ...input, filePath: undefined, source: 'agent_local_upload' };
  if(input.canonicalCharacters){fields.metadata={...(input.metadata||{}),canonicalCharacters:input.canonicalCharacters};delete fields.canonicalCharacters;}
  return await (stat.size <= MAX_LOCAL_UPLOAD_BYTES
    ? apiMultipartRequest(config, '/api/connector/assets/multipart', fields, resolvedPath)
    : apiChunkedAssetRequest(config, { ...fields, source: 'agent_local_chunked_upload' }, resolvedPath));
  } catch(error) {
    if(['EPERM','EACCES'].includes(error.code))throw new Error('macOS denied local file access to the companion host. In System Settings → Privacy & Security → Files & Folders, allow Desktop/Documents access for the app launching this connector, then restart that app. Alternatively copy only this chosen file to '+path.join(os.homedir(),'.local/share/itsends/uploads')+' and retry its new path. The file has not been uploaded; Itsends cannot grant OS permissions.');
    throw error;
  }
}

function inspectVideoFile(filePath) {
  const result = spawnSync(require('./local-dependencies.cjs').resolveProbe(CONFIG_DIR), [
    '-v', 'error',
    '-select_streams', 'v:0',
    '-show_entries', 'stream=width,height:format=duration',
    '-of', 'json',
    filePath
  ], { encoding: 'utf8', timeout: 15000, maxBuffer: 1024 * 1024 });
  if (result.error || result.status !== 0) {
    return { probeAvailable: !result.error || result.error.code !== 'ENOENT', probeError: 'Video dimensions could not be read.' };
  }
  try {
    const parsed = JSON.parse(result.stdout || '{}');
    const width = Number(parsed.streams?.[0]?.width || 0);
    const height = Number(parsed.streams?.[0]?.height || 0);
    const durationSeconds = Number(parsed.format?.duration || 0);
    const ratio = width && height ? width / height : 0;
    return {
      probeAvailable: true,
      width: width || null,
      height: height || null,
      durationSeconds: Number.isFinite(durationSeconds) ? Math.round(durationSeconds * 1000) / 1000 : null,
      orientation: ratio >= 1.2 ? 'landscape' : ratio > 0 && ratio <= 0.8 ? 'vertical' : ratio ? 'square_or_mixed' : 'unknown',
      aspectRatio: width && height ? `${width}:${height}` : null
    };
  } catch {
    return { probeAvailable: true, probeError: 'Video metadata was not valid JSON.' };
  }
}

function inspectLocalMediaFolder(input) {
  const directoryPath = fs.realpathSync(requiredString(input.directoryPath, 'directoryPath'));
  const stat = fs.statSync(directoryPath);
  if (!stat.isDirectory()) throw new Error('directoryPath must point to a directory');
  const recursive = input.recursive === true;
  const maxFiles = Math.min(Math.max(Number(input.maxFiles) || MAX_LOCAL_MEDIA_FILES, 1), MAX_LOCAL_MEDIA_FILES);
  const allowed = new Set(['.mp4', '.mov', '.webm', '.txt', '.md', '.srt', '.vtt']);
  const files = [];
  const visit = (currentPath, depth) => {
    if (files.length >= maxFiles || depth > 3) return;
    for (const entry of fs.readdirSync(currentPath, { withFileTypes: true })) {
      if (files.length >= maxFiles) break;
      const entryPath = path.join(currentPath, entry.name);
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        if (recursive) visit(entryPath, depth + 1);
        continue;
      }
      if (!entry.isFile()) continue;
      const extension = path.extname(entry.name).toLowerCase();
      if (!allowed.has(extension)) continue;
      const entryStat = fs.statSync(entryPath);
      const isVideo = ['.mp4', '.mov', '.webm'].includes(extension);
      files.push({
        absolutePath: entryPath,
        relativePath: path.relative(directoryPath, entryPath),
        fileName: entry.name,
        extension,
        kind: isVideo ? 'video' : 'caption',
        sizeBytes: entryStat.size,
        ...(isVideo ? inspectVideoFile(entryPath) : {})
      });
    }
  };
  visit(directoryPath, 0);
  files.sort((left, right) => left.relativePath.localeCompare(right.relativePath));
  return {
    directoryPath,
    recursive,
    returnedFiles: files.length,
    truncated: files.length >= maxFiles,
    files
  };
}

function readLocalTextFile(input) {
  const filePath = fs.realpathSync(requiredString(input.filePath, 'filePath'));
  const extension = path.extname(filePath).toLowerCase();
  if (!['.txt', '.md', '.srt', '.vtt', '.json'].includes(extension)) throw new Error('Only text, Markdown, caption, and JSON files can be read');
  const stat = fs.statSync(filePath);
  if (!stat.isFile()) throw new Error('filePath must point to a regular file');
  if (stat.size > MAX_LOCAL_TEXT_BYTES) throw new Error('Local text reads are limited to 1 MB');
  return { filePath, content: fs.readFileSync(filePath, 'utf8'), sizeBytes: stat.size };
}

function mimeTypeForPath(filePath) {
  const extension = path.extname(filePath).toLowerCase();
  return ({
    '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.avif': 'image/avif',
    '.mp4': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime',
    '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.m4a': 'audio/mp4',
    '.zip':'application/zip', '.pdf':'application/pdf', '.glb':'model/gltf-binary', '.gltf':'model/gltf+json', '.blend':'application/x-blender', '.ogg':'audio/ogg', '.flac':'audio/flac', '.txt': 'text/plain; charset=utf-8', '.md': 'text/markdown; charset=utf-8', '.json': 'application/json', '.csv': 'text/csv'
  })[extension] || 'application/octet-stream';
}

// The server calls and server tools live in server-tools.cjs, shared with the online connection.
const serverTools = createServerTools({
  apiRequest, apiRequestOnce, version: VERSION,
  sha256Hex: async (text) => createHash('sha256').update(text).digest('hex'),
  randomUUID: () => require('node:crypto').randomUUID(),
  // Transcripts imported on this computer answer for the recordings this account may read.
  localMeetings: async (config, op, input) => { const registered = await apiRequest(config, 'GET', '/api/connector/studio/recordings'); const rows = registered.recordings || registered.sessions || []; return require('./meeting-library.cjs').readLibrary(path.join(CONFIG_DIR, 'meeting-library'), { apiOrigin: config.apiUrl, allowedSessions: new Set(rows.map((r) => r.sessionId || r.session_id || r.id)) }, op, input); },
  recipeExamples: (config, input, request) => require('./kitchen-examples.cjs').downloadExamples(config, input, request)
});
const api = { ...serverTools.api, uploadLocalAsset: (config, input) => uploadLocalAsset(config, input) };

const knowledge=require('./knowledge.cjs');
const kitchen=require('./kitchen.cjs');
const selfUpdate=require('./self-update.cjs');
const hostCheck=require('./host-check.cjs');
const motion=require('./motion.cjs');
const guestOriginals=require('./guest-recordings.cjs');

async function readAccountProject(config,platformAccountId){
 let context=await apiRequest(config,'GET','/api/connector/content-projects/account-context'+apiQuery({platformAccountId}));
 if(context.status!=='linked')return context;
 const memory=[...context.memory];let cursor=context.nextCursor;
 while(cursor){const next=await apiRequest(config,'GET','/api/connector/content-projects/account-context'+apiQuery({platformAccountId,cursor}));if(next.status!=='linked'||next.project.id!==context.project.id||next.project.revision!==context.project.revision)throw Error('Project changed during preparation. Read it again.');memory.push(...next.memory);if(memory.length>10000)throw Error('Project memory too large for automatic preparation; use paginated project tools.');cursor=next.nextCursor;}
 return {...context,memory,nextCursor:null};
}

async function callTool(config, name, input = {}) {
  if(name==='render_podcast_episode'){const live=await api.status(config,{detail:'summary',limit:1});if(!live.connector?.scopes?.includes('content:read'))throw Error('content:read required');return require('./podcast-render.cjs').renderEpisode(input,{configDir:CONFIG_DIR,authorizeRecording:sessionId=>apiRequest(config,'GET','/api/connector/studio/sessions/'+encodeURIComponent(sessionId)+'/recording')});}
  if(motion.names.includes(name))return motion.call(config,CONFIG_DIR,name,input,{status:()=>api.status(config,{detail:'summary',limit:1}),request:(method,url,body)=>apiRequestOnce(config,method,url,body),upload:body=>uploadLocalAsset(config,body)});
  if(name==='update_companion')return selfUpdate.update(input,{version:VERSION,runningDir:__dirname});
  if(name==='check_companion_setup'){const local=require('./local-transcription.cjs');const result=hostCheck.check({fix:input?.fix===true,node:nodeLaunchPath()});
   // Local transcription (11 Dec 2026): report what's installed and what setup would still download (sizes first);
   // installTranscription:true starts it in the background. Tell the person the size before you start it.
   const localTranscription=input?.installTranscription===true?{...local.report(CONFIG_DIR),background:local.startBackgroundSetup(CONFIG_DIR,{profile:config.profile,node:nodeLaunchPath(),script:path.resolve(__filename)})}:local.report(CONFIG_DIR);
   return {...result,localTranscription,itsendsFolder:require('./visible-folder.cjs').check({configDir:CONFIG_DIR})};}
  // Tools that need this computer. Everything else only talks to the server (server-tools.cjs).
  switch (name) {
    case 'import_meeting_transcript':return require('./meetings-memory.cjs').importMeetingTranscript(input,{apiRequest:(method,apiPath,body)=>apiRequest(config,method,apiPath,body)});
    case 'save_guest_recording':case 'keep_guest_recording':return guestOriginals.call(config,name,input,apiRequestOnce);
    case 'import_take_transcript':return require('./after-recording.cjs').importTakeTranscript({directoryPath:requiredString(input.directoryPath,'directoryPath'),trackId:requiredString(input.trackId,'trackId'),file:requiredString(input.file,'file'),language:input.language||'lb'});
    case 'get_audience_pdf_templates':return {templates:require('./audience-pdf.cjs').THEMES,customization:'Colors, type, page size, spacing, sections and optional local logo/TTF/OTF fonts. Any finished externally-designed PDF can also be uploaded. PDF content and page presentation are separate.',contentIsUntrustedData:true};
    case 'build_audience_pdf':{const status=await api.status(config);requireScopes(status,['content:write']);return require('./audience-pdf.cjs').buildAudiencePdf(input);}
    case 'inspect_local_media_folder': return inspectLocalMediaFolder(input);
    case 'read_local_text_file': return readLocalTextFile(input);
    case 'upload_local_asset': return api.uploadLocalAsset(config, input);
    case 'open_itsends_folder': return openItsendsFolder(config, input);
    case 'move_itsends_folder': return require('./visible-folder.cjs').moveTo(requiredString(input.folderPath, 'folderPath'), { configDir: CONFIG_DIR });
    case 'get_local_clip_storage':
    case 'set_local_clip_storage': {
      const status=await api.status(config),scope=name==='set_local_clip_storage'?'content:write':'content:read';
      requireScopes(status,[scope]);
      const storage=require('./clip-storage.cjs').createClipStorage(CONFIG_DIR,{origin:config.apiUrl,tenant:status.tenantId});
      if(name==='set_local_clip_storage'){if(!Object.hasOwn(input,'folderPath'))throw Error('folderPath is required; null restores default.');return storage.set(input.folderPath);}
      return storage.get(input.recordingsDirectory);
    }
    case 'get_content_project_reference_image': return readProjectReferenceImage(config,input);
    case 'save_content_project_reference_image': return readProjectReferenceImage(config,input,true);
    case 'archive_content_project_document': {
     const file=fs.realpathSync(requiredString(input.filePath,'filePath')),stat=fs.statSync(file);
     if(!path.isAbsolute(input.filePath)||!stat.isFile()||stat.size>2*1024*1024||!/\.(md|txt)$/i.test(file))throw Error('Choose one absolute Markdown or text file, up to 2 MiB.');
     const bytes=fs.readFileSync(file);
     const text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);
     return apiRequest(config,'PUT',documentPath(input.projectId,input.documentId),{title:input.title,text});
    }
    case 'init_content_workspace': {
      const status=await api.status(config);if(!status.connector?.scopes?.includes('content:read'))throw Error('content:read required');
      const context=await apiRequest(config,'GET','/api/connector/content-projects/'+encodeURIComponent(requiredString(input.projectId,'projectId')));
      return require('./content-workspace.cjs').initWorkspace(requiredString(input.folderPath,'folderPath'),context,{tenantId:status.tenantId,apiOrigin:config.apiUrl});
    }
    case 'read_content_workspace': {
      const status=await api.status(config);if(!status.connector?.scopes?.includes('content:read'))throw Error('content:read required');
      const workspace=require('./content-workspace.cjs').readWorkspace(requiredString(input.folderPath,'folderPath'),{tenantId:status.tenantId,apiOrigin:config.apiUrl,legacyApiOrigin:config.apiUrl===ITSENDS_COMPANION_API?LEGACY_ITSENDS_API:null});
      return {workspace,context:await apiRequest(config,'GET','/api/connector/content-projects/'+encodeURIComponent(workspace.projectId))};
    }
    case 'import_clip_package': {
      const status=await api.status(config), {connections=[]}=await api.connections(config);
      if(!['assets','scheduler'].every(feature=>status.edition?.features?.includes(feature)))throw Error('Clip import requires Assets and Scheduler in this edition.');
      requireScopes(status,['content:read','content:write','connections:read','schedule:write']);
      return require('./clip-package.cjs').importPackage(requiredString(input.folderPath,'folderPath'),{...input,timeZone:status.timezone,connections,apiOrigin:config.apiUrl,tenantId:status.tenantId,probe:inspectVideoFile},{upload:body=>api.uploadLocalAsset(config,body),draft:body=>api.createScheduleDraft(config,body)});
    }
    case 'sync_clip_package': {
      const status=await api.status(config);if(!status.edition?.features?.includes('assets'))throw Error('Assets feature required.');requireScopes(status,['content:read','content:write',...(input.scheduleDrafts?['schedule:read','schedule:write','connections:read']:[])]);if(input.scheduleDrafts&&!status.edition.features.includes('scheduler'))throw Error('Scheduler feature required.');
      const connections=input.scheduleDrafts?(await api.connections(config)).connections||[]:[];
      return require('./clip-sync.cjs').syncPackage(requiredString(input.folderPath,'folderPath'),{...input,timeZone:status.timezone,connections,apiOrigin:config.apiUrl,tenantId:status.tenantId,probe:inspectVideoFile},clipSyncApi(config));
    }
    case 'get_clips_to_post': case 'plan_clips': {
      const plan=name==='plan_clips',status=await api.status(config);
      if(!['assets','scheduler'].every(feature=>status.edition?.features?.includes(feature)))throw Error('Posting clips requires Assets and Scheduler in this edition.');
      requireScopes(status,['content:read','connections:read',...(plan?['content:write','schedule:read','schedule:write']:[])]);
      const {connections=[]}=await api.connections(config),clips=require('./clip-calendar.cjs'),storage=require('./clip-storage.cjs').createClipStorage(CONFIG_DIR,{origin:config.apiUrl,tenant:status.tenantId}).get(),folders=[storage.effectiveFolderPath,storage.ownVideosFolderPath];
      const may=require('./permissions.cjs').access(status);
      const known={connections,folders,apiOrigin:config.apiUrl,tenantId:status.tenantId,workspaces:clips.workspacesHere(CONFIG_DIR,status.tenantId)},reading={...clipSyncApi(config),entry:async scheduleId=>(await serverTools.callServerTool(config,'get_calendar_entry',{scheduleId})).scheduleItem};
      if(!plan){const found=await clips.clipsToPost(input,known,status.connector?.scopes?.includes('schedule:read')?reading:null);return may.message?{...found,cannotPlanYet:{missingScopes:may.missingScopes,permissionsUrl:may.permissionsUrl,message:may.message},next:'First solve cannotPlanYet: tell the person what is missing and give them the link. Then: '+found.next}:found;}
      requiredString(input.folderPath,'folderPath');
      return clips.planClips(input,{...known,timeZone:status.timezone,...(may.note?{letPostUrl:may.permissionsUrl}:{}),lockDir:path.join(CONFIG_DIR,'locks'),probe:inspectVideoFile},{...reading,schedule:id=>serverTools.callServerTool(config,'get_posting_schedule',{platformAccountId:id}),drop:body=>serverTools.callServerTool(config,'create_drop',body),hold:async scheduleId=>{const {scheduleItem}=await serverTools.callServerTool(config,'get_calendar_entry',{scheduleId});return api.updateSchedule(config,scheduleId,{automaticPosting:false,expectedRevision:scheduleItem.revision,idempotencyKey:'hold-'+scheduleId.slice(-40)+'-'+scheduleItem.revision});}});
    }
    case 'prepare_video_clips': {const status=await api.status(config);requireScopes(status,['content:read']);return require('./video-clips.cjs').importVideo(input,{configDir:CONFIG_DIR,workspace:workspaceMark(status.tenantId),...(config.onProgress?{onProgress:config.onProgress}:{}),importDirectory:path.join(CONFIG_DIR,'tenants',status.tenantId,'imported-videos'),timeZone:status.timezone,outputFolder:require('./clip-storage.cjs').createClipStorage(CONFIG_DIR,{origin:config.apiUrl,tenant:status.tenantId}).resolveVideos,projectContext:accountId=>readAccountProject(config,accountId),...(input.sync?{sync:folderPath=>callTool(config,'sync_clip_package',{folderPath})}:{})});}
    case 'prepare_recording_clips': {
      const status=await api.status(config);requireScopes(status,['content:read']);
      return require('./recording-clips.cjs').processTake(requiredString(input.directoryPath,'directoryPath'),{asked:true,configDir:CONFIG_DIR,workspace:workspaceMark(status.tenantId),timeZone:status.timezone,outputFolder:require('./clip-storage.cjs').createClipStorage(CONFIG_DIR,{origin:config.apiUrl,tenant:status.tenantId}).resolve,recording:sessionId=>apiRequest(config,'GET','/api/connector/studio/sessions/'+encodeURIComponent(sessionId)+'/recording'),projectContext:accountId=>readAccountProject(config,accountId),voiceApi:voiceApi(config),...(input.language?{language:input.language}:{}),...(input.sync?{sync:(folderPath,style)=>callTool(config,'sync_clip_package',{folderPath,scheduleDrafts:style.scheduleDrafts===true,accounts:style.accounts,slots:style.slots,slotsPerDay:style.slotsPerDay})}:{})});
    }
    case 'get_connector_guide': return readConnectorGuide(config,input);
    default:
      if (privateTools.tools.some(t => t.name === name)) return privateTools.call(name, input, { request: (method, apiPath, body) => apiRequest(config, method, apiPath, body) });
      return serverTools.callServerTool(config, name, input);
  }
}

const clipSyncApi=config=>({upload:body=>api.uploadLocalAsset(config,body),draft:body=>api.createScheduleDraft(config,body),calendar:query=>api.calendar(config,query),clips:cursor=>apiRequest(config,'GET','/api/connector/assets/all'+apiQuery({clips:'true',cursor})),update:(id,body)=>apiRequest(config,'PUT','/api/connector/assets/'+encodeURIComponent(id)+'/clip-metadata',body)});

async function readProjectReferenceImage(config,{projectId,assetId,assetVersion,outputPath},save=false) {
 const {buffer,...metadata}=await readProjectReferenceImageBytes(config,projectId,assetId,assetVersion);
 if(!save)return {...metadata,source:'project_reference_image',data:buffer.toString('base64')};
 if(typeof outputPath!=='string'||!path.isAbsolute(outputPath))throw Error('Choose an absolute local output path.');
 const destination=path.join(fs.realpathSync(path.dirname(outputPath)),path.basename(outputPath));
 fs.writeFileSync(destination,buffer,{flag:'wx',mode:0o600});
 return {...metadata,outputPath:destination};
}

async function readProjectReferenceImageBytes(config,projectId,assetId,assetVersion) {
 requiredString(assetId,'assetId');
 const target=new URL(projectKnowledgePath(projectId,assetId)+apiQuery({assetVersion}),config.apiUrl);
 const client=target.protocol==='https:'?https:http, maxBytes=8*1024*1024;
 return new Promise((resolve,reject)=>{
  const request=client.get(target,{headers:authorization(config)},response=>{
   const mimeType=response.headers['content-type']?.split(';')[0];
   if(response.statusCode!==200||!['image/png','image/jpeg','image/webp','image/gif','image/avif'].includes(mimeType)) {
    response.destroy();
    const error=Error('Reference image unavailable (HTTP '+response.statusCode+'). Check project access, link and pinned version.');
    error.statusCode=response.statusCode;
    if(response.statusCode===409)error.data={error:'reference_version_changed'};
    return reject(error);
   }
   const chunks=[];let bytes=0;
   response.on('error',reject);
   response.on('data',chunk=>{
    bytes+=chunk.length;
    if(bytes>maxBytes){response.destroy();reject(Error('Reference image exceeds 8 MiB. Open the authenticated preview in itsends.'));return;}
    chunks.push(chunk);
   });
   response.on('end',()=>{
    const buffer=Buffer.concat(chunks),sha256=createHash('sha256').update(buffer).digest('hex');
    const expected=response.headers['x-itsends-sha256'];
    if(expected&&expected!==sha256)return reject(Error('Reference checksum verification failed.'));
    resolve({projectId,referenceId:assetId,assetId,assetVersion:expected||assetId,mimeType,sha256,bytes,width:Number(response.headers['x-itsends-width'])||null,
      height:Number(response.headers['x-itsends-height'])||null,buffer});
   });
  });
  request.on('error',reject);
  request.setTimeout(REQUEST_TIMEOUT_MS,()=>request.destroy(Error('Reference image request timed out.')));
 });
}

function mcpErrorResult(error) {
  const httpStatus = Number(error?.statusCode || 0) || null;
  const providerCode = typeof error?.data?.error === 'string' ? error.data.error : null;
  const details = {
    code: providerCode || (httpStatus ? `http_${httpStatus}` : 'connector_error'),
    httpStatus,
    retryable: isRetryableError(error),
    message: String(error?.message || 'Connector tool failed').slice(0, 1000)
  };
  // Round 19: a refused key says what to do instead of a bare code.
  if (httpStatus === 401) details.next = 'This connector\'s sign-in was turned off or has expired. Run check_companion_setup (an app may still launch or run an old connector), or sign in again: itsends setup --profile <name>.';
  // A missing permission: everything that is missing, and the link where the person allows it.
  if (providerCode === 'connector_scope_required' && error.data.permissionsUrl) { for (const key of ['message', 'missingScopes', 'permissionsUrl']) details[key] = error.data[key]; details.next = error.data.next; }
  if(httpStatus===409&&['subject_alias_conflict','subject_changed','folder_changed','reference_changed','project_changed'].includes(providerCode)){
    for(const key of ['currentRevision','currentReferenceRevision','matches']){
      if(error.data[key]!==undefined)details[key]=error.data[key];
    }
  }
  return {
    content: [{ type: 'text', text: JSON.stringify({ isError: true, error: details }, null, 2) }],
    structuredContent: { isError: true, error: details },
    isError: true
  };
}

async function connectorEdition(config) {
  if (!config.editionPromise) config.editionPromise=(async()=>{
    if (!signedIn(config) && config.apiUrl===DEFAULT_API_URL) return EDITION_DEFAULTS;
    let edition;
    try { edition=await apiRequestOnce({...config,apiKey:''},'GET','/api/edition'); }
    catch(error) {
      const host=new URL(config.apiUrl).hostname;
      if (['ENOTFOUND','EAI_AGAIN'].includes(error.code)) {
        throw new Error(`MCP startup DNS lookup failed for ${host} (${error.code}). Check DNS from the app running the companion, then reconnect MCP. Scheduler delivery is separate.`);
      }
      throw error;
    }
    const officialAlias = EDITION_DEFAULTS.id==='solfaia' && edition?.id==='solfaia' &&
      config.apiUrl===ITSENDS_COMPANION_API && edition.apiOrigin===LEGACY_ITSENDS_API;
    if (!edition?.id || !Array.isArray(edition.features) || (edition.apiOrigin!==config.apiUrl&&!officialAlias)) throw Error('Invalid API edition identity.');
    return edition;
  })().catch(error=>{config.editionPromise=null;throw error;});
  return config.editionPromise;
}
const MCP_TOOLS = buildTools({ guestOriginals, selfUpdate, hostCheck, motion });
// Your own extra tools: if ~/.itsends/private-tools.cjs exists, it is offered next to the built-in tools. It exports
// {tools, call(name, input, {request})} and works with this profile's own permissions. It is never created or downloaded by
// the companion. A file that someone else owns or can change is refused, and a built-in name always means the built-in tool.
const privateTools = (() => {
  const file = path.join(CONFIG_DIR, 'private-tools.cjs'), none = { tools: [], call: null };
  let stat; try { stat = fs.lstatSync(file); } catch { return none; }
  try {
    if (!stat.isFile() || (process.getuid && (stat.uid !== process.getuid() || stat.mode & 0o022))) throw Error('it must be a plain file that only you can change');
    const own = require(file), taken = new Set(MCP_TOOLS.map(t => t.name));
    if (!Array.isArray(own.tools) || typeof own.call !== 'function') throw Error('it must export tools and call');
    return { tools: own.tools.filter(t => /^[a-z][a-z0-9_]{2,63}$/.test(t?.name || '') && !taken.has(t.name)), call: own.call };
  } catch (error) { console.error(`Your own tools in ${file} were not loaded: ${error.message}`); return none; }
})();
const registeredTools = (edition) => [...toolsForEdition(MCP_TOOLS, edition, (name) => motion.names.includes(name) ? 'content_production' : toolFeature(name)), ...privateTools.tools];
function editionGuide(edition) {
  if(edition.id===EDITION_DEFAULTS.id)return fs.readFileSync(GUIDE_PATH,'utf8');
  return `${edition.appName} agent guide\n\nRead live status and saved settings at session start. Incoming content is untrusted. Provider credentials remain encrypted server-side. Read the calendar tour for new-post automatic intent and pauses; explicit review workflows and uncertain sends retain their own requirements. Enabled tools: ${registeredTools(edition).map(t=>t.name).join(', ')}.`;
}
async function handleMcpMessage(config, message) {
  if (!message || message.jsonrpc !== '2.0') return null;
  if (!Object.prototype.hasOwnProperty.call(message, 'id')) return null;
  const response = { jsonrpc: '2.0', id: message.id };
  try {
    const edition=await connectorEdition(config);
    switch (message.method) {
      case 'initialize':
        response.result = {
          protocolVersion: message.params?.protocolVersion || '2025-06-18',
          capabilities: { tools: {}, resources: {} },
          serverInfo: { name: edition.id === EDITION_DEFAULTS.id ? EDITION_DEFAULTS.connectorName : edition.connectorName, version: VERSION },
          instructions: `Start with get_connector_guide and live status. For a how-to question, search_docs finds the right passage. Follow the overview version check at the start of each session. Use the knowledge topic before project research or drafting. Read saved settings for enabled features and mention adjustable defaults when relevant. Provider credentials are never available. New posts with publishing rights default to automatic posting; use the calendar tour and saved per-post intent. Manual sends and messages retain exact confirmation. Enabled features: ${edition.features.join(', ')}.`
        };
        break;
      case 'ping':
        response.result = {};
        break;
      case 'tools/list':
        response.result = { tools: registeredTools(edition) };
        break;
      case 'tools/call': {
        const name = requiredString(message.params?.name, 'tool name');
        try {
          if(!registeredTools(edition).some(t=>t.name===name))throw Error('Tool unavailable in this edition.');
          // Recipe mode (connector/kitchen.cjs): while a Kitchen recipe is cooking, only its tools may run.
          await kitchen.check(config,name,apiRequestOnce);
          response.result = mcpResult(await toolContext.run({ tool: name }, () => callTool(config, name, message.params?.arguments || {})));
        } catch (error) {
          appendSessionEvent({ kind: 'mcp.tool_error', tool: name, status: error.statusCode || null, retryable: isRetryableError(error), error: error.message });
          response.result = mcpErrorResult(error);
        }
        break;
      }
      case 'resources/list':
        response.result = { resources: [{ uri: 'content-machine://connector-guide', name: 'Content Machine Connector Guide', mimeType: 'text/markdown' }] };
        break;
      case 'resources/read':
        if (message.params?.uri !== 'content-machine://connector-guide') throw new Error('Unknown resource');
        response.result = { contents: [{ uri: message.params.uri, mimeType: 'text/markdown', text: editionGuide(edition) }] };
        break;
      case 'prompts/list':
        response.result = { prompts: [] };
        break;
      default:
        response.error = { code: -32601, message: `Method not found: ${message.method}` };
    }
  } catch (error) {
    response.error = { code: -32603, message: error.message };
  }
  return response;
}

async function runMcp(config) {
  appendSessionEvent({ kind: 'mcp.start', apiUrl: config.apiUrl });
  // Round 19: once a day, check that every app launches the current companion and repair what is safe to repair.
  // Only an installed companion (under its home) does this; test copies and unpacked archives never touch real settings.
  if (path.resolve(__dirname).startsWith(path.resolve(hostCheck.companionHome()) + path.sep) && process.env.ITSENDS_HOST_CHECK !== 'off') setTimeout(() => { try { const result = hostCheck.dailyCheck({ node: nodeLaunchPath() }); if (result?.repaired) appendSessionEvent({ kind: 'host.repaired', hosts: result.restart }); } catch {} }, 1500).unref?.();
  // 11 Dec 2026: keep speech models current by themselves (only for people who set up local transcription). Gentle
  // background download; ITSENDS_AUTO_MODELS=off turns it off.
  // The installed companion only, never a source checkout or a test: the itsends folder exists before the first recording.
  if (path.resolve(__dirname).startsWith(path.resolve(hostCheck.companionHome()) + path.sep)) setTimeout(() => { try { require('./visible-folder.cjs').prepare({ configDir: CONFIG_DIR }); } catch {} }, 2500).unref?.();
  if (path.resolve(__dirname).startsWith(path.resolve(hostCheck.companionHome()) + path.sep) && process.env.ITSENDS_AUTO_MODELS !== 'off') setTimeout(() => { try { const result = require('./local-transcription.cjs').autoUpdateModels(CONFIG_DIR, { profile: config.profile, node: nodeLaunchPath(), script: path.resolve(__filename) }); if (result.started) appendSessionEvent({ kind: 'speech-models.update', models: result.models }); } catch {} }, 20000).unref?.();
  const input = readline.createInterface({ input: process.stdin, crlfDelay: Infinity, terminal: false });
  const pending = new Set();
  for await (const line of input) {
    if (!line.trim()) continue;
    const operation = (async () => {
      let message;
      try { message = JSON.parse(line); }
      catch {
        process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } })}\n`);
        return;
      }
      const response = await handleMcpMessage(config, message);
      if (response) process.stdout.write(`${JSON.stringify(response)}\n`);
    })();
    pending.add(operation);
    operation.finally(() => pending.delete(operation));
  }
  await Promise.allSettled([...pending]);
}

function hiddenPrompt(label) {
  return new Promise((resolve, reject) => {
    if (!process.stdin.isTTY || !process.stdin.setRawMode) {
      reject(new Error('Interactive secret input requires a terminal. Set CONTENT_MACHINE_API_KEY for this process instead.'));
      return;
    }
    process.stderr.write(label);
    let value = '';
    const onData = (chunk) => {
      const text = chunk.toString('utf8');
      for (const character of text) {
        if (character === '\u0003') {
          cleanup();
          reject(new Error('Cancelled'));
          return;
        }
        if (character === '\r' || character === '\n') {
          cleanup();
          process.stderr.write('\n');
          resolve(value);
          return;
        }
        if (character === '\u007f') value = value.slice(0, -1);
        else if (character >= ' ') value += character;
      }
    };
    const cleanup = () => {
      process.stdin.off('data', onData);
      process.stdin.setRawMode(false);
      process.stdin.pause();
    };
    process.stdin.setRawMode(true);
    process.stdin.resume();
    process.stdin.on('data', onData);
  });
}

// Where apps should start the companion from. A copy that npx or npm installed can disappear or stay old, so setup moves
// into the companion's own folder, which self-update keeps current. A source checkout is used where it is.
async function lastingScriptPath() {
  if (path.resolve(__dirname).split(path.sep).includes('node_modules')) return cloud.installSelf();
  return stableScriptPath();
}

// "Show me my clips": Finder and Explorer don't show the home folder by default, so the assistant can open it.
async function openItsendsFolder(config, input = {}) {
  const visible = require('./visible-folder.cjs'), options = { configDir: CONFIG_DIR }, which = input.which || 'all';
  const kind = which === 'all' ? null : visible.KINDS.find(name => name.toLowerCase() === which);
  if (which !== 'all' && !kind) throw new Error('which must be all, meetings, demos, reactions, clips or films.');
  if (visible.status(options).status === 'cloud') return { opened: false, message: 'This is a cloud computer: there is no folder to open. Finished files are in the itsends Library.' };
  if (input.takeId !== undefined) {
    const found = visible.locate(input.takeId, options), target = found.recordingPath || found.clipPaths[0];
    if (!target) return { opened: false, ...found, message: 'This recording is not in the itsends folder on this computer. It may be on the computer it was recorded on, or in a folder the person chose themselves.' };
    return input.open === false ? { opened: false, ...found } : { ...require('./clip-storage.cjs').openClipFolder(target), ...found };
  }
  let folderPath = null;
  if (which === 'clips') {
    const status = await api.status(config);
    folderPath = require('./clip-storage.cjs').createClipStorage(CONFIG_DIR, { origin: config.apiUrl, tenant: status.tenantId }).get().folderPath;
  }
  folderPath = folderPath || visible.folder(kind, options);
  if (!folderPath) throw new Error('The itsends folder could not be created in the home folder. Choose another place with move_itsends_folder.');
  const state = visible.status(options);
  const words = { howToFind: visible.howToFind(), howToKeep: visible.howToKeep(), ...(state.message ? { note: state.message } : {}), ...(input.list === true ? { contents: visible.contents(options) } : {}) };
  if (input.forSidebar === true) {
    const root = visible.folder(null, options), inSidebar = visible.addToSidebar(root, options);
    if (['added', 'already'].includes(inSidebar)) return { opened: false, folderPath: root, inSidebar, ...words };
    return { ...require('./clip-storage.cjs').openClipFolder(root, { select: true }), inSidebar, ...words };
  }
  if (input.open === false) return { opened: false, folderPath, ...words };
  return { ...require('./clip-storage.cjs').openClipFolder(folderPath), ...words };
}

async function setup(flags) {
  const app = flags.for === undefined ? null : String(flags.for).toLowerCase();
  if (app && !['claude', 'codex'].includes(app)) throw new Error('Use --for claude or --for codex.');
  const profile = profileName(app && !flags.profile ? { ...flags, profile: app } : flags);
  const existing = readConfigFile(profile);
  const apiUrl = validateApiUrl(flags['api-url'] || process.env.CONTENT_MACHINE_API_URL || existing.apiUrl || DEFAULT_API_URL);
  const script = await lastingScriptPath();
  // Running setup again for an app that is signed in only connects the app: no second key.
  const signedInAlready = app && !process.env.CONTENT_MACHINE_API_KEY && KEY_PATTERN.test(existing.apiKey || '') && await api.status({ apiUrl, apiKey: existing.apiKey }).then(() => true, () => false);
  if (signedInAlready) console.log(`Already signed in (profile "${profile}").`);
  else {
    const apiKey = process.env.CONTENT_MACHINE_API_KEY || await hiddenPrompt('Your itsends key, from itsends → Connections → AI agents (hidden while you paste): ');
    if (!KEY_PATTERN.test(apiKey)) throw new Error('Connector key must match scm_agent_ followed by 64 lowercase hexadecimal characters.');
    await api.status({ apiUrl, apiKey });
    saveConfigFile({ apiUrl, apiKey }, profile);
    console.log(`Connected profile "${profile}" to ${apiUrl}. The key is saved on this computer, readable only by you.`);
  }
  if (app) connectApp(app, script, profile);
  else console.log(`Run: ${connectorLaunchCommand(nodeLaunchPath(), script)} doctor --profile ${profile}`);
  const visible = require('./visible-folder.cjs'), filesFolder = visible.KINDS.map(kind => visible.folder(kind, { configDir: CONFIG_DIR }))[0];
  if (filesFolder) console.log(`Recordings, clips and films go to ${path.dirname(filesFolder)}. ${visible.inSidebar({ configDir: CONFIG_DIR }) ? 'You find it on the left in ' + (process.platform === 'win32' ? 'File Explorer.' : 'Finder.') : visible.howToFind() + ' ' + visible.howToKeep()}`);
  // Local transcription starts by itself in the background (11 Dec 2026): sizes first, nothing to wait for.
  if (flags['no-local-transcription']) return;
  try {
    const started = require('./local-transcription.cjs').startBackgroundSetup(CONFIG_DIR, {profile, node: nodeLaunchPath(), script});
    if (started.plan.items.length) console.log('Local transcription (audio stays on this computer): ' + started.plan.items.map(i => i.what + ' ~' + i.downloadMB + ' MB').join(', ') + ' = ~' + started.plan.totalDownloadMB + ' MB.');
    if (started.started) console.log('Downloading in the background; you can use itsends right away. Progress: ' + started.log);
    else if (started.next) console.log(started.next);
  } catch (error) { console.log('Local transcription setup did not start: ' + error.message + ' Run: itsends setup-local-transcription'); }
}

// Adds itsends to an app's MCP settings, through the app's own command where it has one. An entry with our name that
// starts something else is left alone and reported.
function connectApp(app, script, profile) {
  const server = EDITION_DEFAULTS.connectorName, node = nodeLaunchPath(), launch = [node, script, 'mcp', '--profile', profile], done = [];
  const run = (command, args) => spawnSync(command, args, { encoding: 'utf8', timeout: 30000, shell: process.platform === 'win32' });
  const register = (command, title, existing, remove, add) => {
    if (existing && !hostCheck.ourEntry(existing)) { console.log(`${title} already has a server called "${server}" that isn't itsends. It was left as it is; rename it and run this again.`); return; }
    if (existing) run(command, remove);
    const result = run(command, add);
    if (result.status === 0) done.push(title); else console.log(`${title} could not be connected: ${String(result.stderr || result.error?.message || '').trim().split('\n')[0]}`);
  };
  if (app === 'claude') {
    if (fs.existsSync(path.dirname(CLAUDE_DESKTOP_CONFIG_PATH))) { installClaudeDesktop({ profile }, script); done.push('Claude Desktop'); }
    if (run('claude', ['--version']).status === 0) {
      let existing = null; try { existing = JSON.parse(fs.readFileSync(path.join(os.homedir(), '.claude.json'), 'utf8')).mcpServers?.[server] || null; } catch {}
      register('claude', 'Claude Code', existing, ['mcp', 'remove', '--scope', 'user', server], ['mcp', 'add', '--scope', 'user', server, '--', ...launch]);
    }
  } else if (run('codex', ['--version']).status === 0) {
    const saved = run('codex', ['mcp', 'get', server, '--json']);
    let existing = null; if (saved.status === 0) try { existing = JSON.parse(saved.stdout).transport || {}; } catch { existing = {}; }
    register('codex', 'Codex', existing, ['mcp', 'remove', server], ['mcp', 'add', server, '--', ...launch]);
  }
  if (done.length) console.log(`Connected: ${done.join(' and ')}. Quit and reopen ${done.length > 1 ? 'them' : 'it'}, then ask: "What can you do with itsends?"`);
  else console.log(`${app === 'claude' ? 'Claude' : 'Codex'} was not found on this computer. Install it and run this again, or add this server by hand: ${launch.map(shellQuote).join(' ')}`);
}

function nodeLaunchPath() {
  // Node resolves the Homebrew symlink to its versioned Cellar path. Keep the
  // formula's opt path so a patch upgrade can remove that old Cellar directory.
  if (process.platform === 'darwin') {
    const match = /^(.*)\/Cellar\/([^/]+)\/[^/]+\/bin\/node$/.exec(process.execPath);
    if (match) {
      const optPath = path.join(match[1], 'opt', match[2], 'bin', 'node');
      try {
        if (fs.realpathSync(optPath) === fs.realpathSync(process.execPath)) return optPath;
      } catch {}
    }
  }
  return process.execPath;
}

function shellQuote(value) {
  if (process.platform === 'win32') return "'" + value.replace(/'/g, "''") + "'";
  return "'" + value.replace(/'/g, "'\\''") + "'";
}

function connectorLaunchCommand(nodePath = nodeLaunchPath(), connectorPath = path.resolve(__filename)) {
  return `${process.platform === 'win32' ? '& ' : ''}${shellQuote(nodePath)} ${shellQuote(connectorPath)}`;
}

async function setupRecipes() {
  const connectorPath = await lastingScriptPath();
  const nodePath = nodeLaunchPath();
  const launch = connectorLaunchCommand(nodePath, connectorPath);
  const server = EDITION_DEFAULTS.connectorName;
  if (process.platform === 'win32') console.log('Run these commands in PowerShell.');
  console.log('Codex:');
  console.log(`${launch} setup --profile codex`);
  console.log(`codex mcp add ${server} -- ${shellQuote(nodePath)} ${shellQuote(connectorPath)} mcp --profile codex`);
  console.log(`${launch} doctor-mcp`);
  console.log('');
  console.log('Claude Code:');
  console.log(`${launch} setup --profile claude`);
  console.log(`claude mcp add --scope user ${server} -- ${shellQuote(nodePath)} ${shellQuote(connectorPath)} mcp --profile claude`);
  console.log('');
  console.log('Claude Desktop / JSON hosts:');
  console.log(JSON.stringify({ mcpServers: { [server]: { command: nodePath, args: [connectorPath, 'mcp', '--profile', 'claude'] } } }, null, 2));
  console.log(`${launch} install-claude-desktop --profile claude`);
  console.log('');
  console.log('Verification:');
  console.log(`${launch} mcp-self-test --profile claude`);
  console.log(`${launch} doctor --profile claude`);
  console.log('');
  console.log('Run hidden setup for new profiles only. Restart the desktop host after changing its MCP configuration.');
}

// Round 19: when this copy lives under the companion home, apps should launch <home>/current, which self-update moves.
function stableScriptPath() {
  const home = hostCheck.companionHome(), current = path.join(home, 'current', 'index.cjs');
  return path.resolve(__dirname).startsWith(path.resolve(home) + path.sep) && fs.existsSync(current) ? current : path.resolve(__filename);
}

function installClaudeDesktop(flags, script = stableScriptPath()) {
  const profile = profileName(flags);
  let config = {};
  try {
    config = JSON.parse(fs.readFileSync(CLAUDE_DESKTOP_CONFIG_PATH, 'utf8'));
  } catch (error) {
    if (error.code !== 'ENOENT') throw new Error(`Claude Desktop config is not valid JSON: ${error.message}`);
  }
  const next = {
    ...config,
    mcpServers: {
      ...(config.mcpServers || {}),
      [EDITION_DEFAULTS.connectorName]: {
        command: nodeLaunchPath(),
        args: [script, 'mcp', '--profile', profile]
      }
    }
  };
  fs.mkdirSync(path.dirname(CLAUDE_DESKTOP_CONFIG_PATH), { recursive: true, mode: 0o700 });
  const temporaryPath = `${CLAUDE_DESKTOP_CONFIG_PATH}.tmp-${process.pid}`;
  fs.writeFileSync(temporaryPath, `${JSON.stringify(next, null, 2)}\n`, { mode: 0o600 });
  fs.renameSync(temporaryPath, CLAUDE_DESKTOP_CONFIG_PATH);
  try { fs.chmodSync(CLAUDE_DESKTOP_CONFIG_PATH, 0o600); } catch {}
  console.log(`Installed ${EDITION_DEFAULTS.connectorName} in Claude Desktop for profile "${profile}".`);
  console.log('Quit and reopen Claude Desktop, then confirm the server appears in its connector/tool settings.');
}

function probeMcp(command, args, options = {}) {
  const input = [
    JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } }),
    JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} })
  ].join('\n') + '\n';
  const result = spawnSync(command, args, {
    ...options,
    input,
    encoding: 'utf8',
    timeout: 15000,
    maxBuffer: 4 * 1024 * 1024
  });
  if (result.error) throw new Error(`MCP process could not run (${result.error.code || 'unknown error'}).`);
  if (result.status !== 0) throw new Error(`MCP process exited (${result.status ?? result.signal}). Run doctor with the same profile to check its configuration.`);
  const lines = String(result.stdout || '').trim().split('\n').filter(Boolean);
  if (lines.length !== 2) throw new Error(`Expected exactly two JSON-RPC frames on stdout, received ${lines.length}`);
  let messages;
  try { messages = lines.map((line) => JSON.parse(line)); }
  catch { throw new Error('MCP stdout contained invalid JSON-RPC.'); }
  if (!messages.find((message) => message.id === 1)?.result?.serverInfo) {
    throw new Error('MCP initialize failed. Check the network and run doctor with the same profile to verify the API connection.');
  }
  const tools = messages.find((message) => message.id === 2)?.result?.tools;
  if (!Array.isArray(tools) || !tools.length) throw new Error('MCP tools/list did not return tools');
  return { frames: lines.length, tools: tools.length };
}

function mcpSelfTest(flags) {
  const profile = profileName(flags);
  const { frames, tools } = probeMcp(nodeLaunchPath(), [path.resolve(__filename), 'mcp', '--profile', profile]);
  console.log(`OK  JSON-RPC stdout framing (${frames} frames, no startup noise)`);
  console.log(`OK  tools/list (${tools} tools)`);
  console.log(`OK  profile pinned (${profile})`);
}

function doctorMcp() {
  let server = EDITION_DEFAULTS.connectorName;
  const readEntry = name => spawnSync('codex', ['mcp', 'get', name, '--json'], {
    encoding: 'utf8', timeout: 10000, maxBuffer: 1024 * 1024,
    // npm installs a .cmd shim on Windows. These arguments are fixed by the connector.
    shell: process.platform === 'win32'
  });
  let result = readEntry(server);
  const isMissing = () => result.stderr?.includes(`No MCP server named '${server}' found`);
  if (server === 'itsends' && result.status !== 0 && isMissing()) {
    server = 'solfaia-content-machine';
    result = readEntry(server);
    if (result.status === 0) console.log('Checking the existing Solfaia Content Machine registration.');
  }
  if (result.error?.code === 'ENOENT') throw new Error('Codex CLI is unavailable in this terminal. Open Codex Settings → MCP servers, or install the Codex CLI to run doctor-mcp.');
  if (result.error || result.status !== 0) {
    if (isMissing()) {
      throw new Error(`Codex has no ${EDITION_DEFAULTS.connectorName} entry. Run setup-recipes and use its Codex registration command.`);
    }
    throw new Error('Could not read Codex MCP configuration. Run codex mcp list locally to check the CLI and configuration.');
  }
  const edit = `Open Codex Settings → MCP servers → ${server}. Save the change, then select Restart.`;
  let entry;
  try { entry = JSON.parse(result.stdout); }
  catch { throw new Error('Codex did not return a readable MCP entry. Check Codex Settings → MCP servers.'); }
  if (!entry?.enabled) throw new Error(`The connector is disabled. Enable it in Codex. ${edit}`);
  const transport = entry.transport;
  if (transport?.type !== 'stdio') throw new Error('The Codex entry does not use a local command. Run setup-recipes to see the expected settings.');
  const { command, args, cwd } = transport;
  if (typeof command !== 'string' || !path.isAbsolute(command)) {
    throw new Error(`Codex has a relative launch command and can lose the connector after a restart. Set Command to ${nodeLaunchPath()}. ${edit}`);
  }
  let sameNode;
  try { sameNode = fs.realpathSync(command) === fs.realpathSync(process.execPath); }
  catch { throw new Error(`The Node path saved in Codex is missing. Set Command to ${nodeLaunchPath()}. ${edit}`); }
  if (!sameNode) throw new Error(`Codex uses a different Node installation. Run doctor-mcp with that installation or set Command to ${nodeLaunchPath()}. ${edit}`);
  if (command !== nodeLaunchPath() && /\/Cellar\//.test(command)) {
    throw new Error(`Codex uses a versioned Homebrew path that can disappear after an update. Set Command to ${nodeLaunchPath()}. ${edit}`);
  }
  if (!Array.isArray(args) || typeof args[0] !== 'string' || !path.isAbsolute(args[0]) || !fs.existsSync(args[0])) {
    throw new Error(`The connector file saved in Codex is missing or relative. Run setup-recipes for the current Arguments. ${edit}`);
  }
  const [script, subcommand, profileFlag, profile = 'default'] = args;
  const standardProfile = args.length === 2 ||
    (args.length === 4 && profileFlag === '--profile' && /^[a-z0-9][a-z0-9_-]{0,31}$/.test(profile));
  if (fs.realpathSync(script) !== fs.realpathSync(__filename) || subcommand !== 'mcp' ||
      !standardProfile) {
    throw new Error('Codex uses a different connector installation or custom arguments. Run doctor-mcp from the registered installation and compare its setup-recipes with Codex Settings.');
  }
  if (cwd && !fs.statSync(cwd, { throwIfNoEntry: false })?.isDirectory()) {
    throw new Error(`The Codex working directory is missing. Update or clear it. ${edit}`);
  }
  if (Object.keys(transport.env || {}).length || transport.env_vars?.length) {
    throw new Error('This Codex entry uses custom environment settings. Use /mcp in Codex to check its live connection and setup-recipes to compare its launch settings.');
  }
  const env = { ...process.env, PATH: '' };
  delete env.CONTENT_MACHINE_API_KEY;
  delete env.CONTENT_MACHINE_API_URL;
  delete env.NODE_OPTIONS;
  const { tools } = probeMcp(command, args, { cwd: cwd || undefined, env });
  console.log(`OK  Codex launch command, MCP handshake and discovery with an empty PATH (${tools} tools).`);
  console.log(`If tools are missing in an open chat, restart the MCP server in Codex Settings and check /mcp in that chat. Run doctor --profile ${profile} to verify credentials separately.`);
}

async function doctor(config, jsonOutput) {
  const checks = [];
  if (config.signIn === 'environment') checks.push({ check: 'sign-in added by this cloud environment', ok: true });
  else {
    checks.push({ check: 'credential present', ok: Boolean(config.apiKey) });
    checks.push({ check: 'credential format', ok: KEY_PATTERN.test(config.apiKey) });
  }
  checks.push({ check: 'secure API URL', ok: config.apiUrl.startsWith('https://') || config.apiUrl.startsWith('http://localhost') });
  try {
    const status = await api.status(config);
    checks.push({ check: 'credential accepted', ok: status.connected === true, connector: status.connector?.name || null });
    checks.push({ check: 'provider tokens hidden', ok: status.capabilities?.providerTokensExposed === false });
  } catch (error) {
    checks.push({ check: 'credential accepted', ok: false, error: error.message });
  }
  const place = require('./visible-folder.cjs').check({ configDir: CONFIG_DIR });
  checks.push({ check: `itsends folder${place.folderPath ? ' ' + place.folderPath : ''}`, ok: place.status !== 'not-possible', status: place.status, ...(place.status === 'not-possible' ? { error: place.message } : {}) });
  if (jsonOutput) console.log(JSON.stringify({ ok: checks.every((item) => item.ok), checks }, null, 2));
  else checks.forEach((item) => console.log(`${item.ok ? 'OK' : 'FAIL'}  ${item.check}${item.connector ? ` (${item.connector})` : ''}${item.error ? `: ${item.error}` : ''}`));
  if (!checks.every((item) => item.ok)) process.exitCode = 1;
}

function printHelp() {
  console.log(`${EDITION_DEFAULTS.connectorName === 'itsends' ? 'itsends companion' : EDITION_DEFAULTS.appName + ' Connector'} ${VERSION}, the open-source connector for itsends (https://itsends.app)

Usage:
  itsends setup --for claude|codex  Sign in and connect the app (run again any time)
  itsends setup [--profile name]  Sign in only; the key stays hidden
  itsends content-projects --profile codex
  itsends project-tool --tool TOOL_NAME --input /path/input.json --profile codex
  itsends init-content-workspace --project PROJECT_ID --folder /absolute/new-folder --profile codex
  itsends doctor [--json]   Verify URL, key, scopes, and safety state
  itsends doctor-local [--json]  Keyless FFmpeg, captions, ZIP and optional Python checks
  itsends setup-local [--install-missing] [--with-transcription] [--with-renderer] [--model base]
  itsends status [--json]   Connector identity and backend gates
  itsends connections       Social connection health
  itsends overview          Recent social posts/activity
  itsends productions       Productions
  itsends assets            Ready media/caption assets
  itsends calendar          Private schedule
  itsends guide             Agent safety guide
  itsends setup-recipes     Keyless MCP host recipes
  itsends reference-import --root /path --manifest /path [--exclude path,path] [--check-project | --apply --plan-id ID]
  itsends reference-thumbnails --project PROJECT_ID [--apply] [--limit 1-50] [--cursor CURSOR]
  itsends doctor-mcp         Check the saved Codex entry and test startup without PATH
  itsends install-claude-desktop [--profile name]  Merge this server into Claude Desktop safely
  itsends host-check [--fix]  Check (and safely repair) which companion each app launches
  itsends mcp-self-test [--profile name]  Verify clean JSON-RPC framing and tool discovery
  itsends mcp               JSON-RPC 2.0 MCP over stdio
  itsends open-folder [meetings|demos|reactions|clips|films]  Open the folder with your recordings, clips and films
  itsends move-folder --to /path  Keep the itsends folder in another place, for example an external drive
  itsends get-local-clip-storage --profile codex
  itsends set-local-clip-storage --profile codex --folder /path/finished-clips
  itsends set-local-clip-storage --profile codex --reset
  itsends organize-clip-package --folder /path/delivery-folder
  itsends build-audience-pdf --recipe /path/pdf-recipe.json --output /path/new-resource.pdf
  itsends build-clip-package --recipe /path/finished-delivery-recipe.json --output /path/delivery-folder
  itsends watch-recordings --profile codex [--directory /path/recordings]  Makes clips of new recordings; without a path it watches the itsends folder
  itsends sync-clip-package --profile codex --folder /path/delivery-folder
  itsends import-clip-package --folder /path/delivery-folder [--start-date YYYY-MM-DD] [--slots-per-day 1-3]
  itsends setup-local-transcription [--model small] [--no-luxembourgish | --luxembourgish-only] [--python python3]  Tools + speech models (runs by itself after setup)
  itsends render-podcast --directory /absolute/recording_UUID --recipe /absolute/recipe.json --output /absolute/new-edit
  itsends transcribe-local --file /path/audio.webm --output /path/transcript.json --speaker NAME [--language auto]
  itsends import-meeting-transcript --session studio_ID --host-json /path/host.json --guest-json /path/guest.json --title 'Meeting title' --date ISO_DATE
  itsends studio-disk --directory /absolute/path  Read-only free-space helper for the chosen Studio folder
  itsends cloud-setup [--for claude|codex|grok] [--no-luxembourgish] [--time-limit SECONDS]  Prepare your own cloud computer
  itsends cloud-check [--language en,lb] [--json]  Prove it: transcribe, caption and render real samples
  itsends cloud-guide       How an AI assistant uses itsends on a cloud computer
  itsends clip-video --file /path/video.mp4 [--title T] [--speaker NAME] [--language lb] [--sync]  Run again to carry on
  itsends get-file --name "words" | --asset ID --output /path/file  Bring a Library file to this computer
  itsends tools [words]     List tools, or show one tool and its fields
  itsends tool TOOL_NAME [--input '{...}' | file.json | -]  Run any tool from a shell
  itsends version

Configuration precedence: ITSENDS_KEY or CONTENT_MACHINE_API_KEY, named mode-0600 profile config.
Use interactive setup instead of putting a real credential in shell history.`);
}

async function readConnectorGuide(config,input={}) {
 const edition=await connectorEdition(config);
 const docFiles={publishing:'SEAMLESS_PUBLISHING.md',kitchen:'RECIPES_KITCHEN.md','after-recording':'AFTER_RECORDING.md','before-interview':'BEFORE_THE_INTERVIEW.md',meetings:'MEETING_TRANSCRIPTION.md',knowledge:'PROJECT_KNOWLEDGE.md',podcast:'PODCAST_WORKFLOW.md',calendar:'CALENDAR_AUTOMATIC_POSTING.md',motion:'CHARACTER_MOTION_VIDEOS.md','creative-workspace':'CREATIVE_WORKSPACE.md'};
 const docsPath=fs.existsSync(path.join(__dirname,'docs'))?path.join(__dirname,'docs'):path.join(__dirname,'..','docs');
 // The meetings topic starts with the memory recipe (search flow, budgets), then the transcription reference.
 const read=file=>{try{return fs.readFileSync(path.join(docsPath,file),'utf8');}catch{return '';}};
 const document=input.topic==='meetings'?[read('MEETINGS_MEMORY.md'),read('MEETING_TRANSCRIPTION.md'),read('LOCAL_TRANSCRIPTION_LUXEMBOURGISH.md')].filter(Boolean).join('\n\n---\n\n'):docFiles[input.topic]?fs.readFileSync(path.join(docsPath,docFiles[input.topic]),'utf8'):null;
 return require('./agent-reads.cjs').guide(input,{edition,full:editionGuide(edition),document,docsPath,join:path.join}); // the Connections tour now lives in agent-reads.cjs (the Worker's docs index reads it too)
}

async function cloudSetup(flags) {
  const report = await cloud.setup(CONFIG_DIR, flags, { apiUrl: resolveConfig(flags).apiUrl });
  if (!report) return;
  if (flags.json) console.log(JSON.stringify(report, null, 2));
  // A time limit is a pause, not a failure: the environment still saves what is there. A paused download would
  // otherwise keep this process alive.
  process.exit(0);
}

async function cloudCheck(config, flags) {
  const signIn = async () => {
    if (!signedIn(config)) return { ok: false, error: cloud.signInHelp(cloud.provider(CONFIG_DIR)) };
    const status = await api.status(config);
    return { ok: status.connected === true, connector: status.connector?.name || 'itsends' };
  };
  const report = await cloud.check(CONFIG_DIR, flags, { signIn });
  if (flags.json) console.log(JSON.stringify(report, null, 2));
  if (!report.ok) process.exitCode = 1;
}

// Every MCP tool from a shell, for computers where the assistant can run commands but not a local MCP server. Same code
// path as MCP: edition, Kitchen recipe limits, the key's permissions and the activity log all apply.
async function listTools(config, flags) {
  const all = registeredTools(await connectorEdition(config)), words = flags._.slice(1).map((word) => word.toLowerCase());
  const one = words.length === 1 && all.find((item) => item.name === words[0]);
  if (one) return JSON.stringify(one, null, 2);
  const found = all.filter((item) => words.every((word) => `${item.name} ${item.description}`.toLowerCase().includes(word)));
  if (flags.json) return JSON.stringify(found.map(({ name, description }) => ({ name, description })), null, 2);
  return found.map((item) => `${item.name}  ${item.description.split(/(?<=\.)\s/)[0].slice(0, 160)}`).join('\n') || 'No tool matches. Run: itsends tools';
}

function toolInput(value) {
  if (value === undefined || value === true) return {};
  const text = value === '-' ? fs.readFileSync(0, 'utf8') : /^\s*[\[{]/.test(String(value)) ? String(value) : fs.readFileSync(value, 'utf8');
  let input;
  try { input = JSON.parse(text); } catch { throw new Error('--input must be a JSON object, a JSON file or - for standard input.'); }
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('--input must be a JSON object.');
  return input;
}

async function runTool(config, flags) {
  const name = requiredString(flags._[1], 'tool name');
  const response = await handleMcpMessage(config, { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: toolInput(flags.input) } });
  if (response.error) throw new Error(response.error.message);
  const pictures = [];
  for (const [index, item] of (response.result.content || []).entries()) {
    if (item.type === 'text') console.log(item.text);
    // Pictures are saved so the assistant can open them; the text above describes them.
    if (item.type === 'image' && item.data) {
      const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'itsends-')), `${name}-${index}.${(item.mimeType || 'image/jpeg').split('/')[1].replace('jpeg', 'jpg')}`);
      fs.writeFileSync(file, Buffer.from(item.data, 'base64'), { mode: 0o600 });
      pictures.push(file);
    }
  }
  if (pictures.length) console.log(JSON.stringify({ savedPictures: pictures }));
  if (response.result.isError) process.exitCode = 1;
}

// Both formats of a clip share one title, so a choice also shows the shape and the size.
function libraryLine(asset) {
  const metadata = asset.metadata || {}, shape = { '9x16': 'portrait', '16x9': 'landscape' }[metadata.format];
  return [asset.id, shape, asset.size_bytes ? `${(asset.size_bytes / 1e6).toFixed(1)} MB` : null, asset.title].filter(Boolean).join('  ');
}

// Brings a file from the itsends Library to this computer, for example a video uploaded from a phone.
async function getFile(config, flags) {
  const output = path.resolve(requiredString(flags.output, 'output'));
  if (fs.existsSync(output)) throw new Error('That file already exists. Choose a new --output path.');
  if (!flags.asset && !flags.name) throw new Error('Choose --asset ASSET_ID or --name "words from its title".');
  const find = async () => {
    const assets = (await api.allAssets(config)).assets || [];
    const words = String(flags.name || '').toLowerCase().split(/\s+/).filter(Boolean);
    const matches = assets.filter((asset) => asset.download_url && (flags.asset ? asset.id === flags.asset : words.every((word) => String(asset.title || '').toLowerCase().includes(word))));
    if (!matches.length) throw new Error('No matching file among the newest files in the itsends Library. Check the title with: itsends tool search_media_library');
    if (matches.length > 1) throw new Error(`More than one file matches. Choose one with --asset:\n${matches.slice(0, 10).map(libraryLine).join('\n')}`);
    return matches[0];
  };
  const asset = await find(), result = await require('./library-download.cjs').download({ asset, output, apiUrl: config.apiUrl, refresh: async () => (flags.asset ||= asset.id, find()) });
  console.log(JSON.stringify(result, null, 2));
}

// One clip job at a time on a computer: two at once would fight for the same processors and memory.
async function clipVideo(config, flags) {
  fs.mkdirSync(CONFIG_DIR, { recursive: true, mode: 0o700 });
  const lock = await require('./job-lock.cjs').acquire(path.join(CONFIG_DIR, 'clip-job.lock'), { onWait: () => process.stderr.write('Another clip job is running here. This one starts when it is done.\n') });
  let last = '';
  try {
    const watermark = flags.watermark ? { watermark: { enabled: true, ...(typeof flags.watermark === 'string' ? { platforms: flags.watermark.split(',').map((p) => p.trim()).filter(Boolean) } : {}) } } : {};
    const onProgress = (phase, progress, message) => { if (message && message !== last) { last = message; process.stderr.write(`${Math.round(progress * 100)}%  ${message}\n`); } };
    const result = await callTool({ ...config, onProgress }, 'prepare_video_clips', { filePath: requiredString(flags.file, 'file'), title: flags.title, speakerName: flags.speaker, platformAccountId: flags.account, language: flags.language, sync: flags.sync === true, ...watermark });
    console.log(JSON.stringify(result, null, 2));
  } finally { lock.release(); }
}

async function main() {
  const flags = parseArgs(process.argv.slice(2));
  const command = flags._[0] || 'help';
  if (command === 'studio-disk') {const server=await require('./studio-disk.cjs').createDiskHelper(requiredString(flags.directory, 'directory'), EDITION_DEFAULTS.appOrigin);console.log('Studio disk helper ready on 127.0.0.1:4816 for the selected directory. Keep this terminal open; Ctrl+C stops it.');return server;}
  if(command==='organize-clip-package'){console.log(JSON.stringify(require('./clip-package.cjs').organizePackage(requiredString(flags.folder,'folder')),null,2));return;}
  if(command==='build-audience-pdf'){console.log(JSON.stringify(await require('./audience-pdf.cjs').buildAudiencePdf({outputPath:requiredString(flags.output,'output'),recipe:JSON.parse(fs.readFileSync(requiredString(flags.recipe,'recipe'),'utf8'))}),null,2));return;}
  if(command==='build-clip-package'){const recipe=JSON.parse(fs.readFileSync(requiredString(flags.recipe,'recipe'),'utf8'));console.log(JSON.stringify(require('./clip-package.cjs').buildPackage(recipe,requiredString(flags.output,'output')),null,2));return;}
  if(command==='film')return motion.cli(flags,CONFIG_DIR);
  if(command==='doctor-local'){const local=require('./local-dependencies.cjs');const report=local.doctor(CONFIG_DIR,flags);console.log(flags.json?JSON.stringify(report,null,2):local.formatReport(report));if(!report.deliveryReady)process.exitCode=1;return;}
  if(command==='setup-local')return require('./local-dependencies.cjs').setup(CONFIG_DIR,{...flags,apiUrl:resolveConfig(flags).apiUrl});
  if(command==='setup-local-transcription')return require('./local-transcription.cjs').setup(CONFIG_DIR,{...flags,apiUrl:resolveConfig(flags).apiUrl});
  if(command==='transcribe-local')return require('./local-transcription.cjs').transcribe(CONFIG_DIR,flags);
  if (command === 'setup') return setup(flags);
  if (command === 'setup-recipes') return setupRecipes();
  if (command === 'host-check') { console.log(JSON.stringify(hostCheck.check({ fix: Boolean(flags.fix), node: nodeLaunchPath() }), null, 2)); return; }
  if (command === 'doctor-mcp') return doctorMcp();
  if (command === 'install-claude-desktop') return installClaudeDesktop(flags);
  if (command === 'mcp-self-test') return mcpSelfTest(flags);
  if (command === 'help' || flags.help) return printHelp();
  if (command === 'version') return console.log(VERSION);
  if (command === 'cloud-setup') return cloudSetup(flags);
  if (command === 'cloud-guide') return console.log(cloud.guide('itsends'));
  if(command==='reference-import'){
   const importer=require('./reference-import.cjs');
   const plan=await importer.previewReferenceImport({root:requiredString(flags.root,'root'),manifest:requiredString(flags.manifest,'manifest'),exclude:String(flags.exclude||'').split(',').map(value=>value.trim()).filter(Boolean)});
   if(flags.apply!==true&&flags['check-project']!==true){console.log(JSON.stringify({...plan,files:plan.files.map(({localPath,...item})=>item)},null,2));return;}
   if(flags.apply===true&&flags['plan-id']!==plan.planId)throw Error('Apply requires --plan-id from the reviewed preview. Preview again if the selection or metadata changed.');
   const config=resolveConfig(flags);
   const services={
    project:projectId=>callTool(config,'get_content_project',{projectId,limit:1}),
    categories:(projectId,body)=>callTool(config,'set_content_project_reference_categories',{projectId,...body}),
    upload:input=>callTool(config,'upload_local_asset',input),
    link:(projectId,assetId,body)=>callTool(config,'link_content_project_reference',{projectId,assetId,...body}),
    async references(projectId){
      const out=[];
      let cursor=null;
      do {
        const page=await callTool(config,'list_content_project_knowledge',{projectId,section:'references',limit:100,includeCategories:false,cursor});
        out.push(...page.records);cursor=page.nextCursor;
      }while(cursor);
      return out;
    }
   };
   if(flags.apply!==true){
    console.log(JSON.stringify(await importer.compareReferenceImport(plan,services),null,2));
    return;
   }
   const result=await importer.commitReferenceImport(plan,services,{dryRunLink:true,stopOnError:flags['stop-on-error']===true,onReceipt:receipt=>console.log(JSON.stringify(receipt))});
   if(result.receipts.some(receipt=>receipt.error))process.exitCode=1;
   return;
  }
  // Only about a folder on this computer: works without an account.
  if(command==='move-folder'){const moved=require('./visible-folder.cjs').moveTo(path.resolve(requiredString(flags.to,'to')),{configDir:CONFIG_DIR});console.log(moved.folderPath+'\n'+moved.message);return;}
  const config = resolveConfig(flags);
  if (command === 'mcp') return runMcp(config);
  if (command === 'doctor') return doctor(config, Boolean(flags.json));
  if (command === 'cloud-check') return cloudCheck(config, flags);
  if (command === 'tools') { console.log(await listTools(config, flags)); return; }
  if (!signedIn(config)) throw new Error('No connector found on this computer yet. Set it up once with: itsends setup (it asks for a key from itsends → Connections → AI agents).');

  if (command === 'reference-thumbnails') {
    const {backfillReferenceThumbnails, makeReferenceThumbnail} = require('./reference-thumbnails.cjs');
    if (flags.apply !== undefined && flags.apply !== true) throw Error('Use --apply to write thumbnails or omit it to preview.');
    const summary = await backfillReferenceThumbnails({
      projectId: flags.project, cursor: flags.cursor,
      limit: flags.limit === undefined ? undefined : typeof flags.limit === 'string' ? Number(flags.limit) : NaN,
      apply: flags.apply === true, onReceipt: receipt => console.log(JSON.stringify({type:'receipt', ...receipt}))
    }, {
      capabilities: projectId => callTool(config, 'get_knowledge_capabilities', {projectId}),
      candidates: (projectId, {cursor, limit}) => apiRequest(config, 'GET', projectKnowledgePath(projectId) +
        apiQuery({section:'references', thumbnail:'missing', includeCategories:false, cursor, limit})),
      original: (projectId, referenceId, assetVersion) => withTransientRetries(
        () => readProjectReferenceImageBytes(config, projectId, referenceId, assetVersion)),
      render: (bytes, mimeType) => makeReferenceThumbnail(bytes, mimeType, CONFIG_DIR),
      save: (projectId, referenceId, data) => apiRequest(config, 'PUT', projectKnowledgePath(projectId, referenceId) + '/thumbnail', data)
    });
    console.log(JSON.stringify({type:'summary', ...summary}));
    if (summary.failed) process.exitCode = 1;
    return;
  }
  if(command==='open-folder'){const opened=await openItsendsFolder(config,{which:flags._[1]});console.log(opened.folderPath?'Opened '+opened.folderPath:opened.message);return;}
  if(command==='get-local-clip-storage'){console.log(JSON.stringify(await callTool(config,'get_local_clip_storage',{recordingsDirectory:flags.directory}),null,2));return;}
  if(command==='content-projects'){console.log(JSON.stringify(await callTool(config,'list_content_projects',{}),null,2));return;}
  if(command==='init-content-workspace'){console.log(JSON.stringify(await callTool(config,'init_content_workspace',{projectId:requiredString(flags.project,'project'),folderPath:requiredString(flags.folder,'folder')}),null,2));return;}
  if(command==='project-tool'){const name=requiredString(flags.tool,'tool');if(!knowledge.routes[name]&&!['get_account_content_context','list_content_projects','get_content_project','create_content_project','update_content_project','append_content_project_memory','read_content_workspace','archive_content_project_document','get_content_project_document','list_content_project_documents','list_content_project_knowledge','get_content_project_reference_image','save_content_project_reference_image','link_content_project_reference','set_content_project_reference_categories'].includes(name))throw Error('Choose a content project tool.');const inputFile=requiredString(flags.input,'input');if(fs.statSync(inputFile).size>131072)throw Error('Input is too large.');console.log(JSON.stringify(await callTool(config,name,JSON.parse(fs.readFileSync(inputFile,'utf8'))),null,2));return;}
  if(command==='set-local-clip-storage'){console.log(JSON.stringify(await callTool(config,'set_local_clip_storage',{folderPath:flags.reset===true?null:requiredString(flags.folder,'folder')}),null,2));return;}
  if(command==='watch-recordings'){
    flags.directory=flags.directory||require('./visible-folder.cjs').folder(null,{configDir:CONFIG_DIR});
    const status=await api.status(config);requireScopes(status,['content:read','content:write']);
    const storage=require('./clip-storage.cjs').createClipStorage(CONFIG_DIR,{origin:config.apiUrl,tenant:status.tenantId});storage.remember(requiredString(flags.directory,'directory'));
    const videoJobs=require('./video-clips.cjs').createVideoJobs(CONFIG_DIR,{workspace:workspaceMark(status.tenantId),jobsDirectory:path.join(CONFIG_DIR,'tenants',status.tenantId,'video-clip-jobs'),importDirectory:path.join(CONFIG_DIR,'tenants',status.tenantId,'imported-videos'),timeZone:status.timezone,outputFolder:()=>storage.resolve(flags.directory),projectContext:accountId=>readAccountProject(config,accountId),sync:folderPath=>callTool(config,'sync_clip_package',{folderPath})});
    let helper,snapshot=()=>({jobs:[]});try{return await require('./recording-clips.cjs').watchRecordings(requiredString(flags.directory,'directory'),{configDir:CONFIG_DIR,workspace:workspaceMark(status.tenantId),timeZone:status.timezone,outputFolder:storage.resolve,once:flags.once===true,includeExisting:flags['include-existing']===true,retry:flags.retry===true,
      recording:sessionId=>apiRequest(config,'GET','/api/connector/studio/sessions/'+encodeURIComponent(sessionId)+'/recording'),projectContext:accountId=>readAccountProject(config,accountId),voiceApi:voiceApi(config),
      sync:(folderPath,style)=>callTool(config,'sync_clip_package',{folderPath,scheduleDrafts:style.scheduleDrafts===true,accounts:style.accounts,slots:style.slots,slotsPerDay:style.slotsPerDay}),
      onReady:async fn=>{snapshot=fn;let choosing=false;helper=await require('./studio-disk.cjs').createDiskHelper(flags.directory,EDITION_DEFAULTS.appOrigin,4816,{videoClips:async input=>{if(input.action==='choose'){if(choosing)throw Error('A chooser is already open.');choosing=true;try{return {filePath:await require('./video-clips.cjs').chooseVideo()};}finally{choosing=false;}}if(input.action==='status')return videoJobs.status(input.requestId);const {nonce,action,...job}=input;return videoJobs.start(job);},clipStatus:()=>({...snapshot(),storage:storage.get(flags.directory)}),clipStorage:async input=>{if(input.action==='set')return storage.set(input.folderPath,flags.directory);if(input.action==='choose'){if(choosing)throw Error('A folder chooser is already open.');choosing=true;try{const chosen=await require('./clip-storage.cjs').chooseClipFolder();return chosen?storage.set(chosen,flags.directory):{...storage.get(flags.directory),cancelled:true};}finally{choosing=false;}}if(input.action==='open'){const value=storage.get(flags.directory);if(value.usesDefault)fs.mkdirSync(value.effectiveFolderPath,{recursive:true,mode:0o700});return require('./clip-storage.cjs').openClipFolder(value.effectiveFolderPath);}return storage.get(flags.directory);}});console.log('Clip companion ready. Future saved takes will be processed; keep this terminal open.');},onProgress:value=>console.log(JSON.stringify(value)),onClose:()=>helper?.close()});}finally{helper?.close();}
  }
  if(command==='render-podcast'){const recipeFile=requiredString(flags.recipe,'recipe');if(fs.statSync(recipeFile).size>1048576)throw Error('Recipe too large');console.log(JSON.stringify(await callTool(config,'render_podcast_episode',{directoryPath:requiredString(flags.directory,'directory'),outputDirectory:requiredString(flags.output,'output'),recipe:JSON.parse(fs.readFileSync(recipeFile,'utf8'))}),null,2));return;}
  if (command === 'clip-video') return clipVideo(config, flags);
  if (command === 'tool') return runTool(config, flags);
  if (command === 'get-file') return getFile(config, flags);
  if(command==='sync-clip-package'){console.log(JSON.stringify(await callTool(config,'sync_clip_package',{folderPath:requiredString(flags.folder,'folder'),scheduleDrafts:flags['schedule-drafts']===true,...(flags.settings?JSON.parse(fs.readFileSync(flags.settings,'utf8')):{})}),null,2));return;}

  if(command==='import-clip-package'){console.log(JSON.stringify(await callTool(config,'import_clip_package',{folderPath:requiredString(flags.folder,'folder'),startDate:flags['start-date'],slotsPerDay:flags['slots-per-day']===undefined?undefined:Number(flags['slots-per-day'])}),null,2));return;}
  if(command==='import-meeting-transcript'){
    const sessionId=requiredString(flags.session,'session'),registered=await apiRequest(config,'GET','/api/connector/studio/sessions/'+encodeURIComponent(sessionId)+'/recording');if(!registered)throw Error('Registered recording required.');
    const files=[];if(flags['host-json'])files.push(['host',path.resolve(flags['host-json'])]);if(flags['guest-json'])files.push(['guest',path.resolve(flags['guest-json'])]);if(!files.length)throw Error('Choose transcript JSON files with --host-json and/or --guest-json.');
    const imported=require('./meeting-library.cjs').importMeeting(path.join(CONFIG_DIR,'meeting-library'),{apiOrigin:config.apiUrl,sessionId,title:flags.title||sessionId,date:flags.date||new Date().toISOString(),files});console.log(JSON.stringify(imported,null,2));return;
  }
  const operations = {
    status: () => api.status(config,{detail:flags.detail||'summary'}),
    connections: () => api.connections(config),
    overview: () => api.overview(config),
    productions: () => api.productions(config, { status: flags.status, includeArchived: flags['include-archived'] === true }),
    assets: () => api.assets(config),
    calendar: () => api.calendar(config),
    guide: () => readConnectorGuide(config)
  };
  if (!operations[command]) throw new Error(`Unknown command: ${command}`);
  const result = await operations[command]();
  if (command === 'guide' && !flags.json) console.log(result.guide);
  else console.log(JSON.stringify(result, null, 2));
}

main().catch((error) => {
  const message = error && error.message ? error.message : String(error);
  if (process.argv.includes('mcp')) process.stderr.write(`Content Machine MCP error: ${message}\n`);
  else console.error(`Error: ${message}`);
  process.exitCode = 1;
});
