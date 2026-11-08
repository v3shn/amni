'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { Downloader } = require('../lib/downloader');
const { Registry } = require('../lib/registry');
const { handleMessage } = require('../lib/plugins');

test('video search downloads the quoted choice and isolates user, chat and session', async t => {
  const results = [1, 2, 3].map(i => ({ title: `Radhima ${i}`, url: `https://youtu.be/video${i}` }));
  t.mock.method(Downloader.prototype, 'search', async query => {
    assert.equal(query, 'Radhima');
    return results;
  });
  const downloads = [];
  t.mock.method(Downloader.prototype, 'download', async (...args) => {
    downloads.push(args);
    return { buffer: Buffer.alloc(256), mime: 'video/mp4', provider: 'test' };
  });
  const registry = new Registry();
  const config = { prefix: '.', owners: new Set(), publicMode: true, selfCommands: true, botEnabled: true };
  const deps = { config, registry, store: { group: () => ({ antilink: 'off' }) }, logger: { warn() {}, error(error) { throw error; } } };
  require('../plugins/07_download')({ bot: registry.bot.bind(registry), ...deps });
  const sent = [];
  const sock = { sendMessage: async (_jid, payload) => {
    sent.push(payload);
    return { key: { id: 'results-id' } };
  } };
  const message = (text, participant = 'user@s.whatsapp.net', quote = false, jid = 'chat@g.us') => ({
    key: { remoteJid: jid, participant, id: 'incoming' },
    message: { extendedTextMessage: { text, ...(quote ? { contextInfo: {
      stanzaId: 'results-id', quotedMessage: { conversation: 'YouTube results' }
    } } : {}) } }
  });
  await handleMessage(sock, message('.video Radhima'), 'main', deps);
  assert.match(sent[0].text, /1\. Radhima 1[\s\S]*2\. Radhima 2/);
  await handleMessage(sock, message('2'), 'main', deps);
  await handleMessage(sock, message('2', 'other@s.whatsapp.net', true), 'main', deps);
  await handleMessage(sock, message('2', undefined, true, 'other@g.us'), 'main', deps);
  await handleMessage(sock, message('2', undefined, true), 'second', deps);
  assert.equal(downloads.length, 0);
  await handleMessage(sock, message('9', undefined, true), 'main', deps);
  assert.match(sent.at(-1).text, /1 to 3/);
  config.publicMode = false;
  await handleMessage(sock, message('2', undefined, true), 'main', deps);
  assert.equal(downloads.length, 0);
  config.publicMode = true;
  await handleMessage(sock, message('2', undefined, true), 'main', deps);
  assert.deepEqual(downloads, [['youtube', results[1].url, 'video']]);
  assert.ok(sent.some(payload => payload.video));
  await handleMessage(sock, message('2', undefined, true), 'main', deps);
  assert.equal(downloads.length, 1);
});
