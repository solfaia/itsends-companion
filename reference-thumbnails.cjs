'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { createHash } = require('node:crypto');

const maxEdge = 320;
const maxThumbnailBytes = 64 * 1024;
const maxOriginalBytes = 8 * 1024 * 1024;
const formats = {
  'image/jpeg': { extension: '.jpg', demuxer: 'jpeg_pipe', matches: bytes => bytes[0] === 255 && bytes[1] === 216 },
  'image/png': { extension: '.png', demuxer: 'png_pipe', matches: bytes => bytes.subarray(0, 8).equals(pngSignature) },
  'image/webp': { extension: '.webp', demuxer: 'webp_pipe', matches: bytes => bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP' },
  'image/gif': { extension: '.gif', demuxer: 'gif', matches: bytes => ['GIF87a', 'GIF89a'].includes(bytes.toString('ascii', 0, 6)) },
  'image/avif': { extension: '.avif', demuxer: 'mov', matches: bytes => bytes.toString('ascii', 4, 8) === 'ftyp' && /avif|avis/.test(bytes.toString('ascii', 8, 64)) }
};
const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const digest = /^[0-9a-f]{64}$/;
const idPattern = /^[a-zA-Z0-9_-]{1,100}$/;
const cursorPattern = /^[a-zA-Z0-9_-]{1,128}$/;

function renderWithSips(bytes, extension) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'itsends-reference-'));
  try {
    const source = path.join(directory, 'source' + extension);
    const preview = path.join(directory, 'preview.jpg');
    fs.writeFileSync(source, bytes, {mode: 0o600});
    for (const quality of ['65', '45', '25']) {
      const result = spawnSync('/usr/bin/sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', quality,
        '-Z', String(maxEdge), source, '--out', preview], {stdio: 'ignore', timeout: 5000});
      if (result.status !== 0) return null;
      if (fs.statSync(preview).size <= maxThumbnailBytes) return fs.readFileSync(preview);
    }
    return null;
  } finally {
    fs.rmSync(directory, {recursive: true, force: true});
  }
}

function renderWithFFmpeg(bytes, demuxer, configDir) {
  const command = require('./local-dependencies.cjs').resolveFFmpeg(configDir);
  const scale = `scale=w='min(${maxEdge},iw)':h='min(${maxEdge},ih)':force_original_aspect_ratio=decrease`;
  for (const quality of ['5', '12', '24']) {
    const result = spawnSync(command, ['-nostdin', '-v', 'error', '-protocol_whitelist', 'pipe',
      '-f', demuxer, '-threads', '1', '-i', 'pipe:0', '-map', '0:v:0', '-frames:v', '1', '-an',
      '-vf', scale, '-filter_threads', '1', '-c:v', 'mjpeg', '-threads', '1', '-q:v', quality,
      '-map_metadata', '-1', '-f', 'image2pipe', 'pipe:1'], {
      input: bytes, timeout: 5000, maxBuffer: 4 * maxThumbnailBytes
    });
    if (result.status !== 0 && result.error?.code !== 'ENOBUFS') return null;
    if (result.status === 0 && result.stdout.length && result.stdout.length <= maxThumbnailBytes) return result.stdout;
  }
  return null;
}

function makeReferenceThumbnail(bytes, mimeType, configDir) {
  if (!Object.hasOwn(formats, mimeType) || !bytes.length || bytes.length > maxOriginalBytes) return null;
  const format = formats[mimeType];
  if (!format.matches(bytes)) return null;
  try {
    const native = process.platform === 'darwin' ? renderWithSips(bytes, format.extension) : null;
    return native || renderWithFFmpeg(bytes, format.demuxer, configDir);
  } catch {
    return null;
  }
}

async function backfillReferenceThumbnails(options, services) {
  const {projectId, cursor, limit = 20, apply = false, onReceipt} = options;
  if (typeof projectId !== 'string' || !idPattern.test(projectId)) throw Error('Choose an exact project with --project PROJECT_ID.');
  if (cursor !== undefined && (typeof cursor !== 'string' || !cursorPattern.test(cursor))) throw Error('Use the next cursor from a previous run.');
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 50) throw Error('Choose a page size between 1 and 50.');

  const capabilities = await services.capabilities(projectId);
  if (capabilities.operations?.thumbnailBackfill !== true) throw Error('The current project API does not support thumbnail backfill.');
  if (apply && !capabilities.access?.organize) throw Error('This connector needs write access to the selected project.');
  const page = await services.candidates(projectId, {cursor, limit});
  if (!Array.isArray(page.records) || page.records.length > limit ||
      (page.nextCursor != null && (typeof page.nextCursor !== 'string' || !cursorPattern.test(page.nextCursor) || page.nextCursor === cursor))) {
    throw Error('The project returned an invalid thumbnail backfill page.');
  }

  const summary = {projectId, mode: apply ? 'apply' : 'preview', scanned: page.records.length,
    pending: 0, created: 0, unchanged: 0, failed: 0, nextCursor: page.nextCursor ?? null};
  for (const record of page.records) {
    const referenceId = record?.id;
    const assetVersion = record?.assetVersion;
    const receipt = {projectId, referenceId, assetVersion};
    try {
      if (typeof referenceId !== 'string' || !idPattern.test(referenceId) ||
          assetVersion !== (record.sha256 || referenceId) || (record.sha256 && !digest.test(record.sha256)) ||
          !record.available || !Object.hasOwn(formats, record.contentType) ||
          !Number.isSafeInteger(record.sizeBytes) || record.sizeBytes < 1 || record.sizeBytes > maxOriginalBytes) {
        throw Object.assign(Error('Invalid reference candidate.'), {code: 'invalid_reference_candidate'});
      }
      if (record.thumbnailPath) {
        receipt.action = 'unchanged';
      } else if (!apply) {
        receipt.action = 'pending';
        receipt.originalBytes = record.sizeBytes;
      } else {
        const original = await services.original(projectId, referenceId, assetVersion);
        if ((record.sha256 && original.sha256 !== record.sha256) || original.mimeType !== record.contentType ||
            original.buffer.length !== record.sizeBytes) {
          throw Object.assign(Error('Original checksum or media type changed.'), {code: 'reference_original_changed'});
        }
        const preview = services.render(original.buffer, original.mimeType);
        if (!preview) {
          throw Object.assign(Error('Could not render the image locally. Check the image or local FFmpeg setup.'), {code: 'thumbnail_render_failed'});
        }
        const saved = await services.save(projectId, referenceId, {assetVersion, originalSha256: original.sha256,
          thumbnailBase64: preview.toString('base64')});
        if (saved.referenceId !== referenceId || saved.assetVersion !== assetVersion ||
            typeof saved.thumbnailSha256 !== 'string' || !digest.test(saved.thumbnailSha256) ||
            !['created', 'unchanged'].includes(saved.action) ||
            (saved.action === 'created' && saved.thumbnailSha256 !== createHash('sha256').update(preview).digest('hex'))) {
          throw Object.assign(Error('Malformed thumbnail receipt.'), {code: 'invalid_thumbnail_receipt'});
        }
        receipt.action = saved.action;
        receipt.thumbnailSha256 = saved.thumbnailSha256;
        receipt.originalBytes = original.buffer.length;
        if (saved.action === 'created') receipt.thumbnailBytes = preview.length;
      }
    } catch (error) {
      receipt.action = 'failed';
      const code = error.data?.error || error.code;
      receipt.error = typeof code === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(code) ? code : 'thumbnail_request_failed';
      if (error.statusCode) receipt.httpStatus = error.statusCode;
    }
    summary[receipt.action]++;
    onReceipt?.(receipt);
  }
  return summary;
}

module.exports = {makeReferenceThumbnail, backfillReferenceThumbnails};
