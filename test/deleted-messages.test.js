'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { DeletedMessages } = require('../lib/deleted-messages');
const message = (id, chat = 'person@s.whatsapp.net', content = { conversation: 'Hello' }) => ({
  key: { id, remoteJid: chat, fromMe: false }, message: content
});
function socket() {
  const sent = [];
  return { sent, user: { id: '12345:7@s.whatsapp.net' }, sendMessage: async (jid, payload) => sent.push({ jid, payload }) };
}
const logger = { warn() {} };

test('deleted message is forwarded only once to the linked account', async () => {
  const cache = new DeletedMessages({ enabled: true });
  const sock = socket(), original = message('one');
  cache.remember(original);
  await Promise.all([cache.recover(sock, original.key, logger), cache.recover(sock, original.key, logger)]);
  assert.equal(sock.sent.length, 2);
  assert.ok(sock.sent.every(v => v.jid === '12345@s.whatsapp.net'));
  assert.deepEqual(sock.sent[1].payload.forward, original);
  assert.equal(cache.messages.size, 0);
});
test('cache isolates chats and expires and bounds retained messages', async () => {
  let now = 0;
  const cache = new DeletedMessages({ enabled: true, maxEntries: 2, ttlMs: 100, now: () => now });
  cache.remember(message('same', 'a@s.whatsapp.net'));
  cache.remember(message('same', 'b@s.whatsapp.net'));
  cache.remember(message('new'));
  const sock = socket();
  await cache.recover(sock, message('same', 'a@s.whatsapp.net').key, logger);
  assert.equal(sock.sent.length, 0);
  now = 101;
  await cache.recover(sock, message('new').key, logger);
  assert.equal(sock.sent.length, 0);
  assert.equal(cache.messages.size, 0);
});
test('disabled, self, view-once and disappearing messages are not cached', () => {
  const cache = new DeletedMessages({ enabled: true });
  cache.remember({ ...message('self'), key: { ...message('self').key, fromMe: true } });
  cache.remember(message('view', undefined, { viewOnceMessage: { message: { imageMessage: {} } } }));
  cache.remember(message('expire', undefined, { extendedTextMessage: { text: 'secret', contextInfo: { expiration: 10 } } }));
  cache.remember(message('ephemeral', undefined, { ephemeralMessage: { message: { conversation: 'secret' } } }));
  assert.equal(cache.messages.size, 0);
  const disabled = new DeletedMessages();
  disabled.remember(message('normal'));
  assert.equal(disabled.messages.size, 0);
});
