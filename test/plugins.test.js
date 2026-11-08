'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const original = Module._load;
// Mock only external dependencies; test registration without network or npm install.
Module._load = function(request, parent, isMain) {
  if (request === '@whiskeysockets/baileys') return {
    getContentType: message => Object.keys(message || {})[0],
    downloadMediaMessage: async () => Buffer.alloc(0)
  };
  if (request === 'sharp') return () => ({ resize: () => ({ webp: () => ({ toBuffer: async () => Buffer.alloc(0) }) }) });
  return original.call(this, request, parent, isMain);
};
const { Registry } = require('../lib/registry');
const { loadPlugins } = require('../lib/plugins');
const { handleMessage } = require('../lib/plugins');
const { toJid, textOf } = require('../lib/utils');
const { bot, bindRegistry } = require('../lib');
Module._load = original;

test('all AMNI plugin files load with no duplicate command names', () => {
  Module._load = function(request, parent, isMain) {
    if (request === '@whiskeysockets/baileys') return { getContentType: m => Object.keys(m || {})[0], downloadMediaMessage: async () => Buffer.alloc(0) };
    if (request === 'sharp') return () => ({ resize: () => ({ webp: () => ({ toBuffer: async () => Buffer.alloc(0) }) }) });
    return original.call(this, request, parent, isMain);
  };
  try {
    const registry = new Registry();
    bindRegistry(registry);
    const config = { prefix: '.', name: 'AMNI', creator: 'v3shn' };
    loadPlugins(registry, { config, store: {}, logger: { info() {} } });
    assert.ok(registry.list().length >= 20);
    assert.equal(registry.find('ping').cmd.name, 'ping');
    assert.equal(registry.find('antilink on').match, 'on');
    assert.equal(registry.find('menu tools').match, 'tools');
    bot({ pattern: 'external ?(.*)' }, () => {});
    assert.equal(registry.find('external ok').match, 'ok');
  } finally { Module._load = original; }
});
test('incoming message parsing and API recipients', () => {
  assert.equal(textOf({ message: { conversation: '.ping' } }), '.ping');
  assert.equal(toJid('+91 98765 43210'), '919876543210@s.whatsapp.net');
  assert.throws(() => toJid('abc'), /Invalid recipient/);
});

test('dispatcher enforces private mode and owner-only commands', async () => {
  const registry = new Registry();
  let runs = 0;
  const replies = [];
  registry.bot({ pattern: 'ping' }, async () => { runs++; });
  registry.bot({ pattern: 'secret', ownerOnly: true }, async () => { runs++; });
  const config = { prefix: '.', owners: new Set(['12345678901']), publicMode: false, selfCommands: true, botEnabled: true };
  const dependencies = { config, registry, store: {}, logger: { error() {}, warn() {} } };
  const sock = { sendMessage: async (_jid, payload) => replies.push(payload.text) };
  const message = text => ({ key: { remoteJid: '10987654321@s.whatsapp.net', id: 'test', fromMe: false }, message: { conversation: text } });
  await handleMessage(sock, message('.ping'), 'main', dependencies);
  assert.equal(runs, 0);
  config.publicMode = true;
  await handleMessage(sock, message('.ping'), 'main', dependencies);
  assert.equal(runs, 1);
  await handleMessage(sock, message('.secret'), 'main', dependencies);
  assert.equal(runs, 1);
  assert.match(replies.at(-1), /owners only/);
  const ownerMessage = message('.secret');
  ownerMessage.key.remoteJid = '12345678901@s.whatsapp.net';
  await handleMessage(sock, ownerMessage, 'main', dependencies);
  assert.equal(runs, 2);
});
