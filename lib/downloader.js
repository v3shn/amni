'use strict';

// Independent AMNI download service. Provider endpoints are configured by the operator;
// no unverified third-party API, credentials or borrowed scraper is bundled.
const { spawn } = require('node:child_process');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const dns = require('node:dns/promises');

const MAX_JSON = 512 * 1024;
const DEFAULT_MAX_BYTES = 45 * 1024 * 1024;
const ALLOWED = {
  youtube: new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtu.be', 'www.youtu.be', 'youtube-nocookie.com', 'www.youtube-nocookie.com']),
  instagram: new Set(['instagram.com', 'www.instagram.com', 'm.instagram.com'])
};
const EXTENSIONS = { 'video/mp4': '.mp4', 'video/webm': '.webm', 'audio/mpeg': '.mp3', 'audio/mp4': '.m4a', 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' };

function validateSource(input, platform) {
  if (!Object.hasOwn(ALLOWED, platform)) throw Error('Unsupported download platform');
  let parsed;
  try { parsed = new URL(String(input || '').trim()); } catch { throw Error(`Provide a valid ${platform} HTTPS link`); }
  if (parsed.protocol !== 'https:' || !ALLOWED[platform].has(parsed.hostname.toLowerCase()) || parsed.username || parsed.password || parsed.port) {
    throw Error(`Only public ${platform} HTTPS links are accepted`);
  }
  return parsed.href;
}
function isPublicIp(ip) {
  if (!ip || !net.isIP(ip)) return false;
  if (net.isIP(ip) === 6) {
    const val = ip.toLowerCase();
    // Restrict IPv6 to global unicast; reject mapped/transition addresses.
    return /^[23][0-9a-f]{3}:/.test(val) && !val.startsWith('2001:db8:') && !val.startsWith('2001:0:') && !val.startsWith('2002:');
  }
  const [a, b, c] = ip.split('.').map(Number);
  return !(a === 0 || a === 10 || a === 127 || a >= 224 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 192 && b === 0 && c === 0) || (a === 198 && (b === 18 || b === 19)) || (a === 100 && b >= 64 && b <= 127));
}
async function assertPublicUrl(input) {
  const url = new URL(input);
  if (url.protocol !== 'https:' || url.username || url.password || !url.hostname || url.port) throw Error('Download URL must use HTTPS without custom ports');
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal') || host.endsWith('.test')) throw Error('Private download host blocked');
  const addresses = net.isIP(host) ? [{ address: host }] : await dns.lookup(host, { all: true });
  if (!addresses.length || addresses.some(a => !isPublicIp(a.address))) throw Error('Private download address blocked');
  return url;
}
function findMediaLinks(value, depth = 0, out = []) {
  if (!value || depth > 5 || out.length >= 30) return out;
  if (typeof value === 'string') {
    if (/^https:\/\//i.test(value)) out.push(value);
    return out;
  }
  if (Array.isArray(value)) {
    for (const entry of value.slice(0, 15)) findMediaLinks(entry, depth + 1, out);
    return out;
  }
  if (typeof value !== 'object') return out;
  // Favor actual media links over metadata, thumbnails and original post URLs.
  const priority = ['download_url', 'downloadUrl', 'download', 'hdplay', 'play', 'videoUrl', 'video_url', 'audioUrl', 'audio_url', 'url', 'media', 'medias', 'video', 'audio', 'result', 'data', 'links', 'files'];
  for (const key of priority) if (key in value) findMediaLinks(value[key], depth + 1, out);
  return out;
}
function sniffMime(buffer) {
  if (buffer.subarray(4, 8).toString() === 'ftyp') return /M4A |M4B |mp42|isom|mp41/i.test(buffer.subarray(8, 32).toString()) && /M4A |M4B /i.test(buffer.subarray(8, 16).toString()) ? 'audio/mp4' : 'video/mp4';
  if (buffer.subarray(0, 4).toString('hex') === '1a45dfa3') return 'video/webm';
  if (buffer.subarray(0, 3).toString() === 'ID3' || (buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0)) return 'audio/mpeg';
  if (buffer.subarray(0, 3).toString('hex') === 'ffd8ff') return 'image/jpeg';
  if (buffer.subarray(0, 8).toString('hex') === '89504e470d0a1a0a') return 'image/png';
  if (buffer.subarray(0, 4).toString() === 'RIFF' && buffer.subarray(8, 12).toString() === 'WEBP') return 'image/webp';
  return null;
}
function inferMediaType(buffer, givenType, url) {
  // Prefer magic bytes over untrusted API-provided Content-Type or filename.
  const signature = sniffMime(buffer);
  if (!signature) return null;
  return signature;
}
function ensureValidMedia(buffer, mime, kind) {
  if (buffer.length < 256 || !mime || mime !== sniffMime(buffer)) throw Error('API returned a non-media response');
  if (kind === 'audio' && !mime.startsWith('audio/')) throw Error('API returned a non-audio file');
  if (kind === 'video' && !mime.startsWith('video/') && mime !== 'image/jpeg' && mime !== 'image/png' && mime !== 'image/webp') throw Error('API returned unsupported media');
}
async function readLimited(response, limit) {
  if (!response.ok) throw Error(`Downloader returned HTTP ${response.status}`);
  const length = Number(response.headers.get('content-length') || 0);
  if (length > limit) throw Error('Download exceeds file size limit');
  const reader = response.body?.getReader();
  if (!reader) throw Error('Empty download response');
  const chunks = []; let count = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      count += value.byteLength;
      if (count > limit) throw Error('Download exceeds file size limit');
      chunks.push(Buffer.from(value));
    }
  } finally { await reader.cancel().catch(() => {}); }
  return Buffer.concat(chunks, count);
}
async function safeFetch(url, { method = 'GET', headers = {}, body, timeout = 12000, maxBytes = MAX_JSON, fetcher = fetch } = {}) {
  let current = url;
  for (let redirects = 0; redirects < 4; redirects++) {
    await assertPublicUrl(current);
    const response = await fetcher(current, { method, headers, body, redirect: 'manual', signal: AbortSignal.timeout(timeout) });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get('location');
      await response.body?.cancel();
      if (!location) throw Error('Download redirect has no destination');
      const destination = new URL(location, current);
      if (destination.origin !== new URL(current).origin) {
        // Arbitrary configured API-key headers must never follow a redirect.
        throw Error('Cross-origin download redirect blocked');
      }
      current = destination.href;
      if (response.status === 303 || ((response.status === 301 || response.status === 302) && method === 'POST')) {
        method = 'GET'; body = undefined;
        headers = Object.fromEntries(Object.entries(headers).filter(([key]) => !['content-type', 'content-length'].includes(key.toLowerCase())));
      }
      continue;
    }
    return { body: await readLimited(response, maxBytes), contentType: response.headers.get('content-type') || '', finalUrl: current };
  }
  throw Error('Too many download redirects');
}
function parseProviders(value) {
  if (!value || !String(value).trim()) return [];
  let parsed;
  try { parsed = typeof value === 'string' ? JSON.parse(value) : value; } catch { throw Error('DOWNLOADER_PROVIDERS_JSON must be valid JSON'); }
  if (!Array.isArray(parsed) || parsed.length > 10) throw Error('Download providers must be an array (up to 10)');
  return parsed.map((p, i) => {
    if (!p || typeof p !== 'object' || !p.endpoint || !Array.isArray(p.platforms)) throw Error(`Invalid download provider ${i + 1}`);
    const method = String(p.method || 'GET').toUpperCase();
    if (!['GET', 'POST'].includes(method) || !p.platforms.length || p.platforms.some(v => !Object.hasOwn(ALLOWED, v))) throw Error(`Invalid provider settings at ${i + 1}`);
    const u = new URL(p.endpoint);
    if (u.protocol !== 'https:' || u.username || u.password || u.port) throw Error('Provider endpoints must use public HTTPS');
    return { id: String(p.id || `provider-${i + 1}`).slice(0, 32), endpoint: u.href, method, platforms: p.platforms,
      queryParam: String(p.queryParam || 'url'), keyHeader: p.keyHeader ? String(p.keyHeader) : '', keyEnv: p.keyEnv ? String(p.keyEnv) : '', formatParam: p.formatParam ? String(p.formatParam) : '' };
  });
}
async function runProgram(binary, args, { timeout = 150000, cwd } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(binary, args, { cwd, shell: false, stdio: ['ignore', 'pipe', 'pipe'], env: process.env });
    const chunks = [];
    let size = 0, failure;
    const timer = setTimeout(() => {
      failure = Error('yt-dlp timed out. Try again with another public video.');
      child.kill('SIGKILL');
    }, timeout);
    child.stdout.on('data', chunk => {
      size += chunk.length;
      if (size > 2 * 1024 * 1024) {
        failure = Error('yt-dlp returned too much metadata. Try a shorter search.');
        child.kill('SIGKILL');
      } else chunks.push(chunk);
    });
    // Drain stderr without exposing signed URLs or provider secrets to chat.
    child.stderr.resume();
    child.once('error', error => {
      clearTimeout(timer);
      reject(error.code === 'ENOENT'
        ? Error('yt-dlp was not found. Install yt-dlp or set YT_DLP_BINARY to its executable path, then restart the bot.')
        : error);
    });
    child.once('close', code => {
      clearTimeout(timer);
      if (failure) reject(failure);
      else if (code === 0) resolve(Buffer.concat(chunks).toString('utf8'));
      else reject(Error(`yt-dlp failed (code ${code ?? 'terminated'}). Check that yt-dlp is current and the video is public and accessible.`));
    });
  });
}
function sanitizeName(input) { return String(input || 'amni-media').replace(/[\\/\x00-\x1f:<>"|?*]/g, '_').trim().slice(0, 90) || 'amni-media'; }
async function ytDlpDownload(platform, url, kind, { maxBytes = DEFAULT_MAX_BYTES, binary = 'yt-dlp', execute = runProgram } = {}) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'amni-dl-'));
  const output = path.join(dir, '%(title).70B-%(id)s.%(ext)s');
  const args = ['--ignore-config', '--no-playlist', '--no-progress', '--no-warnings', '--no-part', '--restrict-filenames', '--max-filesize', String(maxBytes), '--socket-timeout', '15', '--retries', '1', '--fragment-retries', '1', '--output', output];
  if (kind === 'audio') args.push('-x', '--audio-format', 'mp3', '--audio-quality', '5');
  else if (platform === 'youtube') args.push('-f', 'bv*[ext=mp4][height<=720]+ba[ext=m4a]/b[ext=mp4][height<=720]/best[height<=720]', '--merge-output-format', 'mp4');
  else args.push('-f', 'best[ext=mp4]/best');
  args.push('--', url);
  try {
    await execute(binary, args, { cwd: dir });
    const names = (await fs.readdir(dir)).filter(n => /\.(mp3|m4a|mp4|webm|jpg|jpeg|png|webp)$/i.test(n));
    if (!names.length) throw Error('yt-dlp produced no supported media file');
    names.sort();
    const file = path.join(dir, names[0]);
    const stat = await fs.stat(file);
    if (stat.size > maxBytes) throw Error('Downloaded media exceeds limit');
    const buffer = await fs.readFile(file);
    const mime = inferMediaType(buffer, '', `https://public.example/${encodeURIComponent(names[0])}`);
    ensureValidMedia(buffer, mime, kind);
    return { buffer, mime, title: names[0].replace(/\.[^.]+$/, ''), fileName: sanitizeName(names[0]), provider: 'yt-dlp' };
  } finally { await fs.rm(dir, { force: true, recursive: true }).catch(() => {}); }
}
async function ytDlpSearch(query, { binary = 'yt-dlp', execute = runProgram } = {}) {
  if (!query || query.length > 150) throw Error('Search text must contain 1–150 characters');
  const output = await execute(binary, ['--ignore-config', '--no-playlist', '--no-warnings', '--flat-playlist', '--skip-download', '--dump-single-json', `ytsearch5:${query}`], { timeout: 35000 });
  const json = JSON.parse(output);
  return (json.entries || []).slice(0, 5).map(v => ({ title: String(v.title || 'Untitled'), url: v.webpage_url || (v.id ? `https://www.youtube.com/watch?v=${v.id}` : ''), duration: v.duration || null })).filter(v => v.url);
}

class Downloader {
  constructor({ providers = [], maxBytes = DEFAULT_MAX_BYTES, binary = 'yt-dlp', fetchMedia = safeFetch, localDownload = ytDlpDownload, localSearch = ytDlpSearch, logger = null, env = process.env } = {}) {
    this.providers = parseProviders(providers);
    this.maxBytes = maxBytes; this.binary = binary; this.fetchMedia = fetchMedia;
    this.localDownload = localDownload; this.localSearch = localSearch;
    this.logger = logger; this.env = env;
  }
  async fromApi(provider, url, kind) {
    const endpoint = new URL(provider.endpoint);
    const headers = { Accept: 'application/json' };
    if (provider.keyEnv && provider.keyHeader) {
      const value = this.env[provider.keyEnv];
      if (!value) throw Error(`${provider.keyEnv} is not configured`);
      headers[provider.keyHeader] = value;
    }
    let body;
    if (provider.method === 'GET') {
      endpoint.searchParams.set(provider.queryParam, url);
      if (provider.formatParam) endpoint.searchParams.set(provider.formatParam, kind);
    } else {
      body = JSON.stringify({ [provider.queryParam]: url, ...(provider.formatParam ? { [provider.formatParam]: kind } : {}) });
      headers['Content-Type'] = 'application/json';
    }
    const response = await this.fetchMedia(endpoint.href, { method: provider.method, headers, body, timeout: 9500, maxBytes: MAX_JSON });
    let payload;
    try { payload = JSON.parse(response.body.toString('utf8')); } catch { throw Error('API response is not JSON'); }
    const links = [...new Set(findMediaLinks(payload))].filter(link => link !== url);
    if (!links.length) throw Error('API response has no media links');
    for (const link of links.slice(0, 4)) {
      try {
        const result = await this.fetchMedia(link, { maxBytes: this.maxBytes, timeout: 60000 });
        const mime = inferMediaType(result.body, result.contentType, result.finalUrl || link);
        ensureValidMedia(result.body, mime, kind);
        return { buffer: result.body, mime, fileName: `amni-${Date.now()}${EXTENSIONS[mime] || '.bin'}`, provider: provider.id };
      } catch { this.logger?.warn?.({ provider: provider.id }, 'API media URL failed'); }
    }
    throw Error('All API media links failed validation or download');
  }
  async download(platform, input, kind = 'video') {
    if (!['video', 'audio'].includes(kind)) throw Error('Unsupported media format');
    const url = validateSource(input, platform);
    const failures = [];
    for (const provider of this.providers) {
      if (!provider.platforms.includes(platform)) continue;
      try { return await this.fromApi(provider, url, kind); }
      catch (error) {
        failures.push(`${provider.id}: unavailable`);
        this.logger?.warn?.({ provider: provider.id }, 'Download provider failed, trying next');
      }
    }
    try { return await this.localDownload(platform, url, kind, { maxBytes: this.maxBytes, binary: this.binary }); }
    catch (error) { throw Error(`All download methods failed. ${failures.length ? `${failures.join(' | ')} | ` : ''}local: ${error.message}`); }
  }
  search(query) { return this.localSearch(query, { binary: this.binary }); }
}
module.exports = { Downloader, validateSource, findMediaLinks, parseProviders, inferMediaType, isPublicIp, assertPublicUrl, safeFetch, ytDlpDownload, ytDlpSearch, runProgram };
