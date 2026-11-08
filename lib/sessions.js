'use strict';
const path = require('node:path');
const fs = require('node:fs/promises');
const { validateName, hasPairedCredentials } = require('./session-setup');
const { createVersionResolver } = require('./wa-version');
const { resetSession } = require('./session-reset');
const { DeletedMessages } = require('./deleted-messages');

class SessionManager {
  constructor(dependencies, options = {}) {
    this.deps = dependencies;
    this.baileys = options.baileys || require('@whiskeysockets/baileys');
    this.resolveVersion = createVersionResolver(this.baileys, message => this.deps.logger.warn(message));
    this.handleMessage = options.handleMessage || require('./plugins').handleMessage;
    this.showQr = options.showQr || (value => require('qrcode-terminal').generate(value, { small: true }));
    this.sessions = new Map();
    this.closed = false;
    this.startedAt = Math.floor(Date.now() / 1000);
  }
  get(name) { return this.sessions.get(name); }
  status() { return [...this.sessions.values()].map(({ name, connected }) => ({ name, connected })); }
  async start() {
    for (const name of this.deps.config.sessions) {
      validateName(name);
      if (this.closed) return;
      if (this.sessions.has(name)) continue;
      const entry = { name, connected: false, retries: 0, saves: Promise.resolve(), timer: null, sock: null, seen: new Set() };
      entry.deletedMessages = new DeletedMessages({ enabled: this.deps.config.antiDelete });
      this.sessions.set(name, entry);
      await this.connect(entry);
    }
  }
  async connect(entry) {
    const { config, logger } = this.deps;
    const { default: makeWASocket, useMultiFileAuthState, DisconnectReason, Browsers } = this.baileys;
    await entry.saves;
    if (this.closed || entry.saveFailed) return;
    const directory = path.join(config.dataDir, 'auth', entry.name);
    await fs.mkdir(directory, { recursive: true, mode: 0o700 });
    const { state, saveCreds } = await useMultiFileAuthState(directory);
    if (this.closed) return;
    const versionOptions = await this.resolveVersion();
    if (this.closed) return;
    const sock = makeWASocket({ ...versionOptions, auth: state, logger: logger.child({ component: 'baileys' }, { level: 'silent' }),
      browser: Browsers.ubuntu('Chrome'), printQRInTerminal: false, markOnlineOnConnect: false, syncFullHistory: false });
    entry.sock = sock;
    const active = () => !this.closed && entry.sock === sock;
    sock.ev.on('creds.update', update => {
      if (!active()) return;
      Object.assign(state.creds, update);
      entry.saves = entry.saves.then(saveCreds).catch(() => {
        entry.saveFailed = true;
        clearTimeout(entry.timer);
        logger.error({ name: entry.name }, 'Credential save failed; stopping session');
        entry.connected = false;
        if (entry.sock === sock) { entry.sock = null; sock.end?.(Error('Credential save failed')); }
      });
    });
    let pairingRequested = false;
    sock.ev.on('connection.update', update => {
      if (!active()) return;
      if (update.qr && !hasPairedCredentials(state.creds)) {
        if (config.pairing[entry.name]) {
          if (!pairingRequested) {
            pairingRequested = true;
            void sock.requestPairingCode(config.pairing[entry.name]).then(code => {
              if (active()) console.log(`[AMNI] Pairing code (${entry.name}): ${code}`);
            }).catch(() => logger.error({ name: entry.name }, 'Pairing code request failed'));
          }
        } else this.showQr(update.qr);
      }
      if (update.connection === 'open') {
        entry.connected = true;
        entry.retries = 0;
        logger.info({ name: entry.name, prefix: config.prefix, publicMode: config.publicMode, selfCommands: config.selfCommands },
          'Connected. Ready for commands.');
      }
      if (update.connection !== 'close') return;
      entry.connected = false;
      entry.sock = null;
      const reason = update.lastDisconnect?.error?.output?.statusCode;
      if (reason === DisconnectReason.loggedOut) {
        entry.deletedMessages.clear();
        clearTimeout(entry.timer);
        entry.saves = entry.saves.then(() => resetSession(config.dataDir, entry.name, this.deps.store)).then(() => {
          logger.warn({ name: entry.name }, `Logged out; session files and database cleared. Run node qr.js ${entry.name} to pair again.`);
        }).catch(() => logger.error({ name: entry.name }, 'Logout cleanup failed; retry pairing after checking file permissions'));
        return;
      }
      const terminal = [DisconnectReason.loggedOut, DisconnectReason.badSession, DisconnectReason.connectionReplaced, DisconnectReason.multideviceMismatch, DisconnectReason.forbidden].filter(v => v !== undefined);
      if (terminal.includes(reason) || ++entry.retries > 8) {
        logger.warn({ name: entry.name, reason }, 'Session stopped; credentials preserved');
        return;
      }
      clearTimeout(entry.timer);
      entry.timer = setTimeout(() => {
        entry.timer = null;
        void this.connect(entry).catch(() => logger.error({ name: entry.name }, 'Session reconnect failed'));
      }, reason === DisconnectReason.restartRequired ? 600 : Math.min(12000, entry.retries * 2000));
    });
    sock.ev.on('messages.upsert', event => {
      if (!active() || event.type !== 'notify') return;
      void (async () => {
        for (const message of event.messages || []) {
          if (!active()) break;
          // Offline messages can arrive as notify after a restart, not just append.
          const timestamp = Number(message.messageTimestamp);
          if (!Number.isFinite(timestamp) || timestamp < this.startedAt || !message.key?.id) continue;
          const id = JSON.stringify([message.key.remoteJid, message.key.participant || '', Boolean(message.key.fromMe), message.key.id]);
          if (entry.seen.has(id)) continue;
          // Reserve before awaiting the handler: upsert batches can overlap.
          entry.seen.add(id);
          if (entry.seen.size > 20000) entry.seen.delete(entry.seen.values().next().value);
          entry.deletedMessages.remember(message);
          await this.handleMessage(sock, message, entry.name, this.deps);
        }
      })().catch(() => logger.error({ name: entry.name }, 'Message event failed'));
    });
    sock.ev.on('messages.update', updates => {
      if (!active()) return;
      const revoke = this.baileys.WAMessageStubType?.REVOKE ?? 1;
      void (async () => {
        for (const { key, update } of updates || []) {
          if (!active()) break;
          if (update?.messageStubType === revoke && update.message === null) {
            await entry.deletedMessages.recover(sock, key, logger);
          }
        }
      })().catch(() => logger.warn('Deleted-message recovery failed'));
    });
    sock.ev.on('group-participants.update', event => {
      if (!active() || !config.botEnabled) return;
      void (async () => {
        const settings = this.deps.store.group(event.id);
        if (!((event.action === 'add' && settings.welcome) || (event.action === 'remove' && settings.goodbye))) return;
        const mentions = event.participants.map(p => typeof p === 'string' ? p : p.id);
        await sock.sendMessage(event.id, { text: `${event.action === 'add' ? 'Welcome' : 'Goodbye'} ${mentions.map(jid => '@' + jid.split('@')[0]).join(', ')}`, mentions });
      })().catch(() => logger.warn({ name: entry.name }, 'Group greeting failed'));
    });
  }
  async close() {
    this.closed = true;
    for (const entry of this.sessions.values()) {
      entry.deletedMessages.clear();
      clearTimeout(entry.timer);
      entry.connected = false;
      const sock = entry.sock;
      entry.sock = null;
      try { sock?.end?.(Error('AMNI shutdown')); } catch {}
    }
    await Promise.all([...this.sessions.values()].map(entry => entry.saves));
  }
}
module.exports = { SessionManager };
