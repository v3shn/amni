'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  Downloader, validateSource, findMediaLinks, parseProviders, inferMediaType, isPublicIp, assertPublicUrl, safeFetch
} = require('../lib/downloader');

test('accepts only supported public HTTPS social-media hosts', () => {
  assert.match(validateSource('https://youtu.be/abc123abc12', 'youtube'), /^https:/);
  assert.match(validateSource('https://www.instagram.com/reel/ABC/', 'instagram'), /instagram/);
  assert.throws(() => validateSource('http://youtu.be/test', 'youtube'), /Only public/);
  assert.throws(() => validateSource('https://youtube.com.evil.test/watch?v=x', 'youtube'), /Only public/);
  assert.throws(() => validateSource('https://127.0.0.1/reel/a', 'instagram'), /Only public/);
  assert.throws(() => validateSource('https://instagram.com@127.0.0.1/reel/a', 'instagram'), /Only public/);
});

test('parses varied response JSON and media signatures', () => {
  assert.deepEqual(findMediaLinks({ data: { medias: [{ url: 'https://cdn.example/movie.mp4' }] } }), ['https://cdn.example/movie.mp4']);
  assert.equal(inferMediaType(Buffer.from('ID3aaaaaaaaaaaaaaaaaaa'), 'audio/mpeg', 'https://example.com/file'), 'audio/mpeg');
  assert.equal(isPublicIp('127.0.0.1'), false);
  assert.equal(isPublicIp('169.254.169.254'), false);
  assert.equal(isPublicIp('10.2.3.4'), false);
  assert.equal(isPublicIp('8.8.8.8'), true);
});

test('provider config is validated and supports two different APIs', () => {
  const providers = parseProviders(JSON.stringify([
    { id: 'one', platforms: ['youtube'], endpoint: 'https://api1.example/dl' },
    { id: 'two', platforms: ['instagram'], endpoint: 'https://api2.example/dl', method: 'POST' }
  ]));
  assert.equal(providers.length, 2);
  assert.throws(() => parseProviders('[{"endpoint":"http://localhost:3000","platforms":["youtube"]}]'), /public HTTPS/);
});

test('tries another API after first fails', async () => {
  const calls = [];
  const movie = Buffer.concat([Buffer.from('0000ftyp'), Buffer.alloc(900)]);
  const d = new Downloader({
    providers: [
      { id: 'failed', platforms: ['youtube'], endpoint: 'https://one.example/api' },
      { id: 'works', platforms: ['youtube'], endpoint: 'https://two.example/api' }
    ],
    fetchMedia: async (url) => {
      calls.push(url);
      if (url.startsWith('https://one.example')) throw Error('endpoint offline');
      if (url.startsWith('https://two.example')) return { body: Buffer.from(JSON.stringify({ result: { download_url: 'https://cdn.example/movie.mp4' } })) };
      return { body: movie, contentType: 'video/mp4', finalUrl: url };
    },
    localDownload: async () => { throw Error('local fallback should not be called'); }
  });
  const result = await d.download('youtube', 'https://youtu.be/abc123abc12');
  assert.equal(result.provider, 'works');
  assert.equal(calls.length, 3);
});

test('falls back to local yt-dlp when every external API fails', async () => {
  const d = new Downloader({
    providers: [{ id: 'broken', platforms: ['instagram'], endpoint: 'https://broken.example/dl' }],
    fetchMedia: async () => { throw Error('503 service unavailable'); },
    localDownload: async (platform, url, kind) => ({ provider: 'yt-dlp', buffer: Buffer.from('ok'), platform, url, kind })
  });
  const result = await d.download('instagram', 'https://www.instagram.com/reel/ABC/');
  assert.equal(result.provider, 'yt-dlp');
  assert.equal(result.platform, 'instagram');
});

test('private-network API media URL is rejected', async () => {
  await assert.rejects(assertPublicUrl('https://localhost/internal'), /Private/);
  await assert.rejects(assertPublicUrl('https://127.0.0.1/secret'), /Private/);
});

test('redirects cannot forward configured API secrets to another origin', async () => {
  let calls = 0;
  await assert.rejects(safeFetch('https://8.8.8.8/api', {
    headers: { 'x-provider-key': 'test-only-key' },
    fetcher: async () => {
      calls++;
      return new Response(null, { status: 302, headers: { location: 'https://1.1.1.1/media' } });
    }
  }), /Cross-origin/);
  assert.equal(calls, 1);
});

test('streamed downloads enforce byte limits without trusting content length', async () => {
  await assert.rejects(safeFetch('https://8.8.8.8/media', {
    maxBytes: 4,
    fetcher: async () => new Response(Buffer.alloc(5))
  }), /size limit/);
});

test('non-global IPv6 and mapped private addresses are blocked', () => {
  for (const ip of ['::ffff:7f00:1', '::ffff:127.0.0.1', 'ff02::1', 'fe80::1', 'fd00::1', '2001:db8::1']) {
    assert.equal(isPublicIp(ip), false, ip);
  }
  assert.equal(isPublicIp('2606:4700:4700::1111'), true);
});
