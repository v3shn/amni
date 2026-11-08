'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { validateName, splitSessions, registerSession, HistorySyncTracker } = require('../lib/session-setup');
const { existingAuth } = require('../qr');

test('QR session names reject traversal and unsafe characters', () => {
  assert.equal(validateName('second_2'), 'second_2');
  for (const name of ['', '../data', 'foo/bar', 'foo bar', '.env', 'a'.repeat(33)]) {
    assert.throws(() => validateName(name));
  }
});

test('QR session registration preserves env values and is idempotent', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'amni-qr-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const env = path.join(dir, '.env');
  await fs.writeFile(env, 'BOT_NAME=AMNI\nSESSIONS=main # initial\nOWNER_NUMBERS=919123456789\n');
  assert.deepEqual(await registerSession(env, 'second'), ['main', 'second']);
  assert.deepEqual(await registerSession(env, 'second'), ['main', 'second']);
  const contents = await fs.readFile(env, 'utf8');
  assert.match(contents, /^SESSIONS=main,second$/m);
  assert.match(contents, /^OWNER_NUMBERS=919123456789$/m);
  assert.equal(contents.split('\n').filter(l => l.startsWith('SESSIONS=')).length, 1);
  assert.deepEqual(splitSessions('a,b,a'), ['a', 'b']);
});

test('QR session config appends a session when env lacks SESSIONS', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'amni-qr-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const env = path.join(dir, '.env');
  await fs.writeFile(env, 'BOT_NAME=AMNI\n');
  assert.deepEqual(await registerSession(env, 'work'), ['main', 'work']);
  assert.match(await fs.readFile(env, 'utf8'), /SESSIONS=main,work/);
});

test('QR session readiness needs connection and observed history or timeout', () => {
  const tracker = new HistorySyncTracker();
  assert.equal(tracker.ready(1000, 0), null);
  assert.equal(tracker.ready(10000, 1000), null);
  assert.equal(tracker.ready(47000, 1000), 'no-history-event');
  tracker.record({ chats: [1, 2], contacts: [3], messages: [4, 5, 6] }, 50000);
  assert.equal(tracker.events, 1);
  assert.equal(tracker.chats, 2);
  assert.equal(tracker.contacts, 1);
  assert.equal(tracker.messages, 3);
  assert.equal(tracker.ready(60000, 1000), null);
  assert.equal(tracker.ready(65000, 1000), 'history-idle');
  assert.equal(tracker.ready(310000, 1000), 'max-wait');
});

test('QR existing auth detects a registered account without connecting', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'amni-auth-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  assert.equal(await existingAuth(dir), false);
  await fs.writeFile(path.join(dir, 'creds.json'), JSON.stringify({ registered: false }));
  assert.equal(await existingAuth(dir), false);
  await fs.writeFile(path.join(dir, 'creds.json'), JSON.stringify({ registered: true }));
  assert.equal(await existingAuth(dir), false);
  const creds = require('@whiskeysockets/baileys').initAuthCreds();
  creds.me = { id: '123:1@s.whatsapp.net' };
  creds.account = { details: 'test-account' };
  assert.equal(creds.registered, false);
  await fs.writeFile(path.join(dir, 'creds.json'), JSON.stringify(creds));
  assert.equal(await existingAuth(dir), true);
});
