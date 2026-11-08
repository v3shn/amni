'use strict';
// Real dependencies and application bootstrap; only WhatsApp transport is mocked.
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
async function smoke() {
  const baileys = require('@whiskeysockets/baileys');
  const { main } = require('../index');
  const { loadConfig } = require('../lib/config');
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'amni-smoke-'));
  const apiKey = crypto.randomBytes(32).toString('hex');
  const config = { ...loadConfig({}), dataDir, sessions: ['main', 'second'], logLevel: 'silent', apiEnabled: true, apiKey, port: 0 };
  let sockets = 0;
  const sessionOptions = { baileys: { ...baileys, default: () => {
    sockets++;
    return { ev: new EventEmitter(), end() {} };
  } } };
  const app = await main({ config, sessionOptions });
  try {
    assert.equal(sockets, 2);
    assert.ok(app.registry.list().length >= 30);
    const base = `http://127.0.0.1:${app.server.address().port}`;
    assert.equal((await fetch(`${base}/health`)).status, 200);
    assert.equal((await fetch(`${base}/api/sessions`)).status, 401);
    const headers = { 'x-api-key': apiKey, 'content-type': 'application/json' };
    const sessions = await (await fetch(`${base}/api/sessions`, { headers })).json();
    assert.equal(sessions.count, 2);
    assert.ok(sessions.sessions.every(s => !s.connected));
    const sent = await fetch(`${base}/api/send`, { method: 'POST', headers, body: JSON.stringify({ to: '12345678901', text: 'offline smoke test' }) });
    assert.equal(sent.status, 503);
    const image = await require('sharp')({ create: { width: 16, height: 16, channels: 3, background: 'white' } }).webp().toBuffer();
    assert.ok(image.length);
    console.log(`Offline startup passed: ${app.registry.list().length} commands, two mocked sessions, real Baileys auth initialization, API health/auth/disconnected-send, sharp conversion.`);
    console.log('No WhatsApp connection or external media download was attempted. Temporary test data was preserved.');
  } finally { await app.shutdown('smoke-test'); }
}
smoke().catch(() => { console.error('Offline startup smoke test failed.'); process.exitCode = 1; });
