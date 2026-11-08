'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { SessionManager } = require('../lib/sessions');

async function setup(t) {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'amni-session-test-'));
  const sockets = [], directories = [], received = [], saved = [];
  const logger = { info() {}, warn() {}, error() {}, child() { return this; } };
  const deps = { config: { dataDir, sessions: ['main', 'second'], pairing: {}, botEnabled: true }, logger, store: { group: () => ({}) } };
  const baileys = {
    default: () => {
      const sock = { ev: new EventEmitter(), end() { this.ended = true; }, sendMessage: async () => {} };
      sockets.push(sock); return sock;
    },
    useMultiFileAuthState: async directory => {
      directories.push(directory);
      return { state: { creds: { registered: true } }, saveCreds: async () => saved.push(directory) };
    },
    Browsers: { ubuntu: browser => ['Ubuntu', browser, '22.04.4'] },
    DisconnectReason: { loggedOut: 401, restartRequired: 515, connectionReplaced: 440 }
  };
  const manager = new SessionManager(deps, { baileys, handleMessage: async (_sock, msg, name) => received.push([name, msg]), showQr() {} });
  t.after(async () => { await manager.close(); /* Preserve test files: user requested no deletion. */ });
  return { manager, sockets, directories, received, saved };
}

test('sessions isolate authentication, save credentials and route only new messages', async t => {
  const { manager, sockets, directories, received, saved } = await setup(t);
  await manager.start();
  assert.equal(manager.sessions.size, 2);
  assert.notEqual(directories[0], directories[1]);
  sockets[0].ev.emit('connection.update', { connection: 'open' });
  sockets[1].ev.emit('connection.update', { connection: 'open' });
  assert.ok(manager.status().every(s => s.connected));
  sockets[0].ev.emit('creds.update', {});
  sockets[0].ev.emit('messages.upsert', { type: 'append', messages: ['old'] });
  const fresh = { key: { remoteJid: 'chat', id: 'new' }, messageTimestamp: manager.startedAt };
  sockets[1].ev.emit('messages.upsert', { type: 'notify', messages: [fresh] });
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(received, [['second', fresh]]);
  await manager.close();
  assert.deepEqual(saved, [directories[0]]);
  assert.ok(sockets.every(s => s.ended));
  assert.ok(manager.status().every(s => !s.connected));
});

test('terminal disconnect does not reconnect or accept stale events', async t => {
  const { manager, sockets, received } = await setup(t);
  await manager.start();
  sockets[0].ev.emit('connection.update', { connection: 'close', lastDisconnect: { error: { output: { statusCode: 401 } } } });
  sockets[0].ev.emit('connection.update', { connection: 'open' });
  sockets[0].ev.emit('messages.upsert', { type: 'notify', messages: ['stale'] });
  assert.equal(manager.get('main').connected, false);
  assert.equal(manager.get('main').timer, null);
  assert.deepEqual(received, []);
});

test('session forwards a cached incoming message after a revoke update', async t => {
  const { manager, sockets } = await setup(t);
  manager.deps.config.antiDelete = true;
  await manager.start();
  const sock = sockets[0], sent = [];
  sock.user = { id: '123:1@s.whatsapp.net' };
  sock.sendMessage = async (jid, payload) => sent.push([jid, payload]);
  const original = { key: { id: 'deleted', remoteJid: 'friend@s.whatsapp.net', fromMe: false },
    messageTimestamp: manager.startedAt, message: { conversation: 'Hello' } };
  sock.ev.emit('messages.upsert', { type: 'notify', messages: [original] });
  sock.ev.emit('messages.update', [{ key: original.key, update: { message: null, messageStubType: 1 } }]);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(sent.length, 2);
  assert.equal(sent[1][0], '123@s.whatsapp.net');
  assert.deepEqual(sent[1][1], { forward: original });
  await manager.close();
  assert.equal(manager.get('main').deletedMessages.messages.size, 0);
});

test('ignores offline commands and duplicate notify deliveries across reconnects', async t => {
  const { manager, sockets, received } = await setup(t);
  await manager.start();
  const msg = (id, timestamp) => ({ key: { remoteJid: 'chat', id }, messageTimestamp: timestamp,
    message: { conversation: '.video test' } });
  const fresh = msg('fresh', manager.startedAt);
  sockets[0].ev.emit('messages.upsert', { type: 'notify', messages: [
    msg('offline', manager.startedAt - 60), msg('missing-time', undefined), fresh
  ] });
  sockets[0].ev.emit('messages.upsert', { type: 'notify', messages: [fresh] });
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(received, [['main', fresh]]);
  await manager.connect(manager.get('main'));
  const next = msg('next', { toString: () => String(manager.startedAt + 1) });
  sockets.at(-1).ev.emit('messages.upsert', { type: 'notify', messages: [fresh, next] });
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(received, [['main', fresh], ['main', next]]);
  // A new process must skip commands predating that new startup.
  manager.startedAt += 10;
  sockets.at(-1).ev.emit('messages.upsert', { type: 'notify', messages: [msg('old-after-restart', manager.startedAt - 1)] });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(received.length, 2);
});

test('logout deletes only the logged-out auth and resets the shared database after saves', async t => {
  const { manager, sockets, directories } = await setup(t);
  await manager.start();
  const dataDir = manager.deps.config.dataDir;
  await fs.writeFile(path.join(directories[0], 'creds.json'), 'old');
  await fs.writeFile(path.join(directories[1], 'creds.json'), 'keep');
  await fs.writeFile(path.join(dataDir, 'settings.json'), '{}');
  let release;
  manager.get('main').saves = new Promise(resolve => { release = resolve; });
  sockets[0].ev.emit('connection.update', { connection: 'close', lastDisconnect: { error: { output: { statusCode: 401 } } } });
  assert.equal(await fs.readFile(path.join(directories[0], 'creds.json'), 'utf8'), 'old');
  release();
  await manager.get('main').saves;
  await assert.rejects(fs.access(directories[0]), { code: 'ENOENT' });
  await assert.rejects(fs.access(path.join(dataDir, 'settings.json')), { code: 'ENOENT' });
  assert.equal(await fs.readFile(path.join(directories[1], 'creds.json'), 'utf8'), 'keep');
});

test('shutdown cancels pending reconnects and start is idempotent', async t => {
  const { manager, sockets } = await setup(t);
  await manager.start();
  await manager.start();
  assert.equal(sockets.length, 2);
  sockets[0].ev.emit('connection.update', { connection: 'close', lastDisconnect: { error: { output: { statusCode: 515 } } } });
  assert.ok(manager.get('main').timer);
  await manager.close();
  assert.equal(manager.get('main').timer._destroyed, true);
});

test('credential updates are merged and a failed save cancels reconnect permanently', async t => {
  const { manager, sockets } = await setup(t);
  const states = [];
  let failSave;
  manager.baileys.useMultiFileAuthState = async () => {
    const state = { creds: { registered: false } };
    states.push(state);
    return { state, saveCreds: () => new Promise((_resolve, reject) => { failSave = reject; }) };
  };
  await manager.start();
  sockets[0].ev.emit('creds.update', { me: { id: 'test:1@s.whatsapp.net' } });
  assert.equal(states[0].creds.me.id, 'test:1@s.whatsapp.net');
  sockets[0].ev.emit('connection.update', { connection: 'close', lastDisconnect: { error: { output: { statusCode: 515 } } } });
  const timer = manager.get('main').timer;
  await new Promise(resolve => setImmediate(resolve));
  failSave(Error('save failed'));
  await manager.get('main').saves;
  assert.equal(timer._destroyed, true);
  assert.equal(manager.get('main').saveFailed, true);
  await manager.connect(manager.get('main'));
  assert.equal(states.length, 2, 'failed session must not reload credentials');
  sockets[0].ev.emit('creds.update', { me: { id: 'stale' } });
  assert.equal(states[0].creds.me.id, 'test:1@s.whatsapp.net');
});
