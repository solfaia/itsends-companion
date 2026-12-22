'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawnSync } = require('child_process');

const REQUIRED_FILTERS = ['ass', 'drawtext', 'scale', 'overlay', 'loudnorm'];
const REQUIRED_ENCODERS = ['libx264', 'aac'];
function execute(command, args, spawn = spawnSync) {
  const result = spawn(command, args, { encoding: 'utf8', timeout: 15000, maxBuffer: 4 * 1024 * 1024, shell: false });
  return { ok: !result.error && result.status === 0, text: `${result.stdout || ''}\n${result.stderr || ''}`.trim() };
}
function settings(configDir) {
  try { return JSON.parse(fs.readFileSync(path.join(configDir, 'local-tools.json'), 'utf8')); } catch { return {}; }
}
function candidates(configDir, flags = {}, platform = process.platform, env = process.env) {
  const saved = settings(configDir);
  const explicit = flags.ffmpeg || env.CONTENT_MACHINE_FFMPEG;
  if (explicit) return [explicit];
  return [...new Set([saved.ffmpeg,
    ...(platform === 'darwin' ? ['/opt/homebrew/opt/ffmpeg-full/bin/ffmpeg', '/usr/local/opt/ffmpeg-full/bin/ffmpeg'] : []),
    'ffmpeg'].filter(Boolean))];
}
function probeBeside(ffmpeg, platform) {
  return ffmpeg === 'ffmpeg' ? 'ffprobe' : path.join(path.dirname(ffmpeg), platform === 'win32' ? 'ffprobe.exe' : 'ffprobe');
}
function checkMedia(configDir, flags = {}, options = {}) {
  const platform = options.platform || process.platform, env = options.env || process.env;
  const spawn = options.spawn || spawnSync;
  let best;
  for (const ffmpeg of candidates(configDir, flags, platform, env)) {
    const version = execute(ffmpeg, ['-version'], spawn);
    if (!version.ok) { best ||= { ready: false, ffmpeg, missing: ['FFmpeg'] }; continue; }
    const ffprobe = flags.ffprobe || env.CONTENT_MACHINE_FFPROBE || probeBeside(ffmpeg, platform);
    const probe = execute(ffprobe, ['-version'], spawn);
    const filters = execute(ffmpeg, ['-hide_banner', '-filters'], spawn);
    const encoders = execute(ffmpeg, ['-hide_banner', '-encoders'], spawn);
    const decoders = execute(ffmpeg, ['-hide_banner', '-decoders'], spawn);
    const has = (list, name) => new RegExp(`^\\s*[A-Z.]{2,6}\\s+${name}\\s`, 'm').test(list.text);
    const missing = [
      ...(!probe.ok ? ['ffprobe'] : []),
      ...REQUIRED_FILTERS.filter(name => !filters.ok || !has(filters, name)).map(name => `filter:${name}`),
      ...REQUIRED_ENCODERS.filter(name => !encoders.ok || !has(encoders, name)).map(name => `encoder:${name}`),
      ...[['h264'], ['vp8', 'libvpx'], ['vp9', 'libvpx-vp9'], ['opus', 'libopus']]
        .filter(names => !decoders.ok || !names.some(name => has(decoders, name))).map(names => `decoder:${names[0]}`)
    ];
    const found = { ready: !missing.length, ffmpeg, ffprobe, version: version.text.split('\n')[0], missing };
    if (found.ready) return found;
    if (!best || best.missing.includes('FFmpeg')) best = found;
  }
  return best;
}
function resolveFFmpeg(configDir) {
  for (const command of candidates(configDir)) {
    if (command === 'ffmpeg' || fs.existsSync(command)) return command;
    if (command === process.env.CONTENT_MACHINE_FFMPEG) return command;
  }
  return 'ffmpeg';
}
function resolveProbe(configDir) {
  const env = process.env;
  if (env.CONTENT_MACHINE_FFPROBE) return env.CONTENT_MACHINE_FFPROBE;
  if (env.CONTENT_MACHINE_FFMPEG) return probeBeside(env.CONTENT_MACHINE_FFMPEG, process.platform);
  const saved = settings(configDir);
  if (saved.ffprobe) return saved.ffprobe;
  for (const ffmpeg of candidates(configDir)) {
    const ffprobe = probeBeside(ffmpeg, process.platform);
    if (ffprobe === 'ffprobe' || fs.existsSync(ffprobe)) return ffprobe;
  }
  return 'ffprobe';
}
function findFont(flags = {}, platform = process.platform, exists = fs.existsSync) {
  const explicit = flags.font || process.env.CONTENT_MACHINE_CAPTION_FONT;
  const fonts = explicit ? [explicit] : platform === 'darwin'
    ? ['/System/Library/Fonts/Supplemental/Arial Black.ttf'] : platform === 'win32'
      ? [path.join(process.env.WINDIR || 'C:\\Windows', 'Fonts', 'arialbd.ttf')]
      : ['/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', '/usr/share/fonts/dejavu-sans-fonts/DejaVuSans-Bold.ttf'];
  return fonts.find(font => exists(font)) || null;
}
function installAdvice(platform = process.platform) {
  if (platform === 'darwin') return ['Install Homebrew from https://brew.sh if it is missing.', 'Run itsends setup-local --install-missing (installs ffmpeg-full through Homebrew).'];
  if (platform === 'win32') return ['Choose a full Windows build linked by https://ffmpeg.org/download.html; install both ffmpeg.exe and ffprobe.exe.', 'Add its bin folder to PATH or pass --ffmpeg and --ffprobe absolute paths, then rerun setup-local.'];
  return ['Use your distribution package manager to install FFmpeg with libass/drawtext/libx264 support, zip, unzip and DejaVu fonts.', 'On Debian/Ubuntu: sudo apt-get install ffmpeg zip unzip fonts-dejavu-core', 'Then rerun itsends setup-local; unsupported builds are reported explicitly.'];
}
function doctor(configDir, flags = {}, options = {}) {
  const platform = options.platform || process.platform, spawn = options.spawn || spawnSync;
  const python = flags.python || (platform === 'win32' ? 'python' : 'python3');
  const check = execute(python, ['-c', 'import sys,venv; assert sys.version_info >= (3,9); print(sys.version.split()[0])'], spawn);
  const root = path.join(configDir, 'local-transcription');
  const venvPython = path.join(root, 'venv', platform === 'win32' ? 'Scripts' : 'bin', platform === 'win32' ? 'python.exe' : 'python');
  const localPython = fs.existsSync(venvPython) ? venvPython : python;
  const renderer = execute(localPython, ['-c', 'import numpy,PIL; print("NumPy/Pillow ready")'], spawn);
  const whisper = execute(localPython, ['-c', 'import io,wave; from faster_whisper.audio import decode_audio; b=io.BytesIO(); w=wave.open(b,"wb"); w.setnchannels(1); w.setsampwidth(2); w.setframerate(16000); w.writeframes(bytes(3200)); w.close(); b.seek(0); assert len(decode_audio(b)) > 0; print("Whisper audio decoder ready")'], spawn);
  const media = checkMedia(configDir, flags, options);
  const archive = ['zip', 'unzip'].map(command => ({ command, available: execute(command, ['-v'], spawn).ok }));
  const font = findFont({ ...flags, font: flags.font || (options.env || process.env).CONTENT_MACHINE_CAPTION_FONT || settings(configDir).captionFont }, platform, options.exists || fs.existsSync);
  return {
    mediaReady: media.ready, deliveryReady: media.ready && Boolean(font) && archive.every(item => item.available),
    renderReady: media.ready && Boolean(font) && renderer.ok,
    node: { version: process.versions.node, supported: Number(process.versions.node.split('.')[0]) >= 18 },
    media, captionFont: font, archive,
    python: { command: python, available: check.ok, version: check.ok ? check.text : null, purpose: 'Optional transcription/rendering only' },
    renderer: { python: localPython, installed: renderer.ok },
    transcription: { installed: whisper.ok, configured: fs.existsSync(path.join(root, 'settings.json')) },
    memoryGiB: Math.round(os.totalmem() / 1024 ** 3),
    installInstructions: installAdvice(platform)
  };
}
function formatReport(report) {
  return [
    `Local media: ${report.mediaReady ? 'ready' : 'needs setup'}`,
    `FFmpeg: ${report.media.ffmpeg}${report.media.version ? ` (${report.media.version})` : ''}`,
    `ffprobe: ${report.media.ffprobe || 'missing'}`,
    ...(report.media.missing.length ? [`Missing capabilities: ${report.media.missing.join(', ')}`] : []),
    `Caption font: ${report.captionFont || 'missing; pass --font /path/font.ttf'}`,
    `ZIP tools: ${report.archive.map(item => `${item.command} ${item.available ? 'ready' : 'missing'}`).join(', ')}`,
    `Python 3.9+ (optional): ${report.python.available ? report.python.version : 'missing'}`,
    `NumPy/Pillow renderer (optional): ${report.renderer.installed ? 'ready' : 'not installed'}`,
    `Whisper (optional): ${report.transcription.configured && report.transcription.installed ? 'configured' : 'not configured'}`,
    ...(!report.deliveryReady ? report.installInstructions : [])
  ].join('\n');
}
function setup(configDir, flags = {}, options = {}) {
  let report = doctor(configDir, flags, options);
  const platform = options.platform || process.platform, spawn = options.spawn || spawnSync;
  if (!report.mediaReady && flags['install-missing']) {
    if (platform !== 'darwin') throw Error(report.installInstructions.join('\n'));
    // No shell, curl installer, sudo or PATH replacement. An explicit command opts into this download.
    const brew = ['/opt/homebrew/bin/brew', '/usr/local/bin/brew', 'brew'].find(command => execute(command, ['--version'], spawn).ok);
    if (!brew) throw Error(report.installInstructions.join('\n'));
    const installed = spawn(brew, ['install', 'ffmpeg-full'], { stdio: 'inherit', shell: false });
    if (installed.error || installed.status !== 0) throw Error('FFmpeg installation failed. Rerun doctor-local to inspect the installed tools.');
    report = doctor(configDir, flags, options);
  }
  if (!report.deliveryReady) throw Error(formatReport(report));
  fs.mkdirSync(configDir, { recursive: true, mode: 0o700 });
  const file = path.join(configDir, 'local-tools.json');
  fs.writeFileSync(file, JSON.stringify({ ffmpeg: report.media.ffmpeg, ffprobe: report.media.ffprobe, captionFont: report.captionFont }, null, 2) + '\n', { mode: 0o600 });
  fs.chmodSync(file, 0o600);
  const finish = () => { const finalReport = doctor(configDir, flags, options); console.log(formatReport(finalReport)); return finalReport; };
  if (flags['with-renderer'] || flags['with-transcription']) {
    // Async since 11 Dec 2026 (it may download the Luxembourgish model); the report follows when it's done.
    return require('./local-transcription.cjs').setup(configDir, { ...flags, 'renderer-only': !flags['with-transcription'], renderer: Boolean(flags['with-renderer']) }).then(finish);
  }
  return finish();
}
module.exports = { checkMedia, resolveFFmpeg, resolveProbe, doctor, setup, formatReport, findFont };
