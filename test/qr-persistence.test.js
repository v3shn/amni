'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const real = require('@whiskeysockets/baileys');
const { pairSession, existingAuth } = require('../qr');
const { verifySavedCredentials } = require('../lib/session-setup');

async function harness(t, mode = 'restart') {
  const authRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'amni-persist-'));
  let loads = 0, saves = 0, completed = 0, opened = false;
  const sockets = [];
  const baileys = { ...real,
    fetchLatestWaWebVersion: async () => ({ isLatest: true, version: [2, 3000, 1] }),
    useMultiFileAuthState: async directory => {
      if (loads) assert.equal(completed, saves, 'reconnect must await pending saves');
      loads++;
      const auth = await real.useMultiFileAuthState(directory);
      if (loads === 2) {
        if (mode === 'logout') assert.equal(auth.state.creds.me, undefined, 'logout must load fresh credentials');
        else assert.ok(auth.state.creds.me?.id);
        assert.equal(auth.state.creds.registered, false);
      }
      return { state: auth.state, saveCreds: async () => {
        saves++;
        // Longer than the restart delay: catches reconnect-before-save races.
        if (mode === 'restart' && loads === 1) await new Promise(resolve => setTimeout(resolve, 700));
        if (mode === 'fail' || (mode === 'final-fail' && saves > 1)) throw Error('private credential data must never appear');
        if (mode !== 'no-write') await auth.saveCreds();
        completed++;
      } };
    },
    default: config => {
      const socket = { ev: new EventEmitter(), ws: { close() {} } };
      sockets.push(socket);
      setImmediate(() => {
        if ((loads === 1 || mode === 'logout') && mode !== 'incomplete') {
          socket.ev.emit('creds.update', { me: { id: '123:1@s.whatsapp.net' }, account: { details: 'fixture' } });
        }
        if (loads === 1 && mode === 'restart') {
          socket.ev.emit('connection.update', { connection: 'close', lastDisconnect: { error: { output: { statusCode: 515 } } } });
          return;
        }
        if (loads === 1 && mode === 'logout') {
          socket.ev.emit('connection.update', { connection: 'close', lastDisconnect: { error: { output: { statusCode: 401 } } } });
          return;
        }
        opened = true;
        socket.ev.emit('connection.update', { connection: 'open' });
        socket.ev.emit('messaging-history.set', { messages: [1], chats: [], contacts: [] });
        assert.equal(config.auth.creds.registered, false);
      });
      return socket;
    }
  };
  // Temporary fixtures only; never touch the project's existing auth folder.
  t.after(() => sockets.forEach(socket => socket.ws.close()));
  return { authRoot, baileys, tracker: { chats: 0, contacts: 0, messages: 0, events: 0, record() { this.events++; }, ready: () => 'history-idle' }, monitorIntervalMs: 5,
    stats: () => ({ loads, saves, completed, opened }) };
}

test('QR pairing persists false-registered credentials through 515 and verifies final save', async t => {
  const options = await harness(t);
  await pairSession('main', options);
  assert.equal(options.stats().loads, 2);
  assert.ok(options.stats().saves >= 2);
  assert.equal(options.stats().completed, options.stats().saves);
  const directory = path.join(options.authRoot, 'main');
  assert.equal(await existingAuth(directory), true);
  const { state } = await real.useMultiFileAuthState(directory);
  assert.equal(state.creds.registered, false);
  await verifySavedCredentials(directory, state.creds, real.BufferJSON.replacer);
});

test('QR pairing replaces a logged-out session with fresh credentials', async t => {
  const options = await harness(t, 'logout');
  await pairSession('main', options);
  assert.equal(options.stats().loads, 2);
  assert.equal(await existingAuth(path.join(options.authRoot, 'main')), true);
});

for (const mode of ['fail', 'final-fail', 'no-write', 'incomplete']) {
  test(`QR pairing refuses success for ${mode} even after open/history`, async t => {
    const options = await harness(t, mode);
    await assert.rejects(pairSession('main', options), error => {
      assert.doesNotMatch(error.message, /private credential data/);
      return /credentials/i.test(error.message);
    });
    assert.equal(options.stats().opened, true);
  });
}

test('persisted credential mismatch and corrupt files cannot verify', async t => {
  const options = await harness(t, 'success');
  await pairSession('main', options);
  const directory = path.join(options.authRoot, 'main');
  const { state, saveCreds } = await real.useMultiFileAuthState(directory);
  const original = state.creds.me.id;
  state.creds.me.id = 'different:2@s.whatsapp.net';
  await assert.rejects(verifySavedCredentials(directory, state.creds, real.BufferJSON.replacer), /do not match/);
  state.creds.me.id = original;
  await fs.writeFile(path.join(directory, 'creds.json'), '{');
  assert.equal(await existingAuth(directory), false);
  await assert.rejects(verifySavedCredentials(directory, state.creds, real.BufferJSON.replacer));
  await saveCreds();
});
