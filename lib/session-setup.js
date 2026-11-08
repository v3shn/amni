'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const { isDeepStrictEqual } = require('node:util');

// QR pairing in Baileys 6.7.24 populates me/account without setting registered.
function hasPairedCredentials(creds) {
  return Boolean(typeof creds?.me?.id === 'string' && creds.me.id &&
    creds.account && creds.signedIdentityKey && creds.signedPreKey && creds.noiseKey);
}

async function verifySavedCredentials(directory, creds, replacer) {
  if (!hasPairedCredentials(creds)) throw Error('Authenticated credentials are incomplete; pairing stopped.');
  const file = await fs.open(path.join(directory, 'creds.json'), 'r+');
  try {
    await file.sync();
    const saved = JSON.parse(await file.readFile('utf8'));
    const expected = JSON.parse(JSON.stringify(creds, replacer));
    if (!hasPairedCredentials(saved) || !isDeepStrictEqual(saved, expected)) {
      throw Error('Saved credentials do not match authenticated state; pairing stopped.');
    }
  } finally { await file.close(); }
}
function validateName(name) {
  if (typeof name !== 'string' || !/^[a-zA-Z0-9_-]{1,32}$/.test(name)) throw Error('Invalid session name');
  return name;
}
function splitSessions(value) {
  return [...new Set(String(value || '').split(',').map(v => v.trim()).filter(Boolean).map(validateName))];
}
async function registerSession(file, name) {
  validateName(name);
  const text = await fs.readFile(file, 'utf8');
  const lines = text.split(/\r?\n/);
  const pattern = /^\s*(?:export\s+)?SESSIONS\s*=/;
  const setting = lines.filter(line => pattern.test(line)).at(-1);
  let value = setting ? setting.slice(setting.indexOf('=') + 1).trim() : 'main';
  value = value.replace(/\s+#.*$/, '').replace(/^(['"])(.*)\1$/, '$2');
  const sessions = splitSessions(value);
  if (!sessions.includes(name)) sessions.push(name);
  let written = false;
  const next = lines.filter(line => {
    if (!pattern.test(line)) return true;
    if (written) return false;
    written = true;
    return true;
  }).map(line => pattern.test(line) ? `SESSIONS=${sessions.join(',')}` : line);
  if (!written) {
    if (next.at(-1) === '') next.pop();
    next.push(`SESSIONS=${sessions.join(',')}`, '');
  }
  await fs.writeFile(file, next.join(text.includes('\r\n') ? '\r\n' : '\n'), { mode: 0o600 });
  return sessions;
}
class HistorySyncTracker {
  constructor() { this.events = this.chats = this.contacts = this.messages = this.lastEventAt = 0; }
  record(event, now = Date.now()) {
    this.events++;
    for (const key of ['chats', 'contacts', 'messages']) this[key] += event[key]?.length || 0;
    this.lastEventAt = now;
  }
  ready(now, connectedAt) {
    if (!connectedAt) return null;
    if (now - connectedAt >= 300000) return 'max-wait';
    if (this.events && now - this.lastEventAt >= 15000) return 'history-idle';
    if (!this.events && now - connectedAt >= 45000) return 'no-history-event';
    return null;
  }
}
module.exports = { validateName, splitSessions, registerSession, HistorySyncTracker, hasPairedCredentials, verifySavedCredentials };
