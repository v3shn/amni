'use strict';
/**
 * AMNI QR session creator by v3shn
 * Usage: node qr.js [session-name] [--reset] [--start]
 * No .env secrets or WhatsApp credentials are printed.
 */
const path = require('node:path');
const fs = require('node:fs/promises');
const { spawn } = require('node:child_process');
const { createVersionResolver } = require('./lib/wa-version');
const { resetSession } = require('./lib/session-reset');
const { validateName, registerSession, HistorySyncTracker, hasPairedCredentials, verifySavedCredentials } = require('./lib/session-setup');

const root = __dirname;
const authRoot = path.join(root, 'data', 'auth');
const MAX_QR_WAIT_MS = 240000; // Time to scan (QR refreshes can occur during this period).

const print = (...args) => console.log(...args);

async function ensureEnv() {
  const dotenvPath = path.join(root, '.env');
  const legacyPath = path.join(root, 'config.env');
  try { await fs.access(dotenvPath); return dotenvPath; } catch {}
  try { await fs.access(legacyPath); return legacyPath; } catch {}
  await fs.copyFile(path.join(root, '.env.example'), dotenvPath);
  await fs.chmod(dotenvPath, 0o600);
  print('[AMNI] Created .env from .env.example. Update OWNER_NUMBERS before running the bot.');
  return dotenvPath;
}

async function existingAuth(directory) {
  try {
    const creds = JSON.parse(await fs.readFile(path.join(directory, 'creds.json'), 'utf8'));
    return hasPairedCredentials(creds);
  } catch { return false; }
}

function startBot() {
  print('\n[AMNI] Starting bot using the saved session(s)...');
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['index.js'], { cwd: root, stdio: 'inherit', env: process.env });
    const interrupt = () => child.kill('SIGINT');
    const terminate = () => child.kill('SIGTERM');
    const removeListeners = () => {
      process.removeListener('SIGINT', interrupt);
      process.removeListener('SIGTERM', terminate);
    };
    process.on('SIGINT', interrupt);
    process.on('SIGTERM', terminate);
    child.on('error', error => { removeListeners(); reject(error); });
    child.on('exit', code => {
      removeListeners();
      resolve(code ?? 1);
    });
  });
}

async function pairSession(name, options = {}) {
  validateName(name);
  require('./lib/signal-logs').quietSignalLogs(require('./lib/logger')('warn'));
  const baileys = options.baileys || require('@whiskeysockets/baileys');
  const resolveVersion = createVersionResolver(baileys, message => print('[AMNI]', message));
  const { default: makeWASocket, useMultiFileAuthState, DisconnectReason, Browsers } = baileys;
  const qrcode = require('qrcode-terminal');
  const pino = require('pino');
  const silentLogger = pino({ level: 'silent' });
  const directory = path.join(options.authRoot || authRoot, name);
  await fs.mkdir(directory, { recursive: true, mode: 0o700 });
  await fs.chmod(directory, 0o700);

  const tracker = options.tracker || new HistorySyncTracker();
  let activeSocket = null;
  let stopped = false;
  let finishing = false;
  let activeAuth;
  let saveError;
  let connectedAt = 0;
  let firstAttemptAt = Date.now();
  let lastShownQr = '';
  let retries = 0;
  let logoutResets = 0;
  let pendingSaves = Promise.resolve();
  let monitor;
  let retryTimer;
  let rejectRun;
  let resolveRun;

  const done = new Promise((resolve, reject) => { resolveRun = resolve; rejectRun = reject; });
  // Attach immediately: a synchronous startup failure may precede await done.
  done.catch(() => {});
  async function drainSaves() {
    let pending;
    do { pending = pendingSaves; await pending; } while (pending !== pendingSaves);
    if (saveError) throw saveError;
  }
  function queueSave(state, saveCreds, update = {}) {
    Object.assign(state.creds, update);
    pendingSaves = pendingSaves.then(async () => {
      if (saveError) throw saveError;
      await saveCreds();
    }).catch(() => {
      saveError = new Error('Could not save credentials; pairing stopped.');
      if (!finishing) void finish(saveError);
    });
  }
  async function cleanup() {
    if (stopped) return;
    stopped = true;
    clearInterval(monitor);
    clearTimeout(retryTimer);
    try { activeSocket?.ws?.close(); } catch {}
    await drainSaves();
  }
  async function finish(error) {
    if (finishing || stopped) return;
    finishing = true;
    // Freeze connection/history processing, but include credential events until cleanup.
    clearInterval(monitor);
    clearTimeout(retryTimer);
    if (!error) {
      try {
        if (!connectedAt || !activeAuth) throw Error('No authenticated connection; pairing incomplete.');
        queueSave(activeAuth.state, activeAuth.saveCreds);
        await drainSaves();
      } catch { error = saveError || new Error('Authenticated credentials could not be saved and verified; pairing stopped.'); }
    }
    try { await cleanup(); } catch { error = saveError || new Error('Could not save credentials; pairing stopped.'); }
    if (!error) {
      try { await verifySavedCredentials(directory, activeAuth.state.creds, baileys.BufferJSON?.replacer); }
      catch { error = new Error('Authenticated credentials could not be saved and verified; pairing stopped.'); }
    }
    if (error) rejectRun(error);
    else resolveRun();
  }
  const signalHandler = () => { void finish(new Error('Cancelled by operator')); };
  process.once('SIGINT', signalHandler);
  process.once('SIGTERM', signalHandler);

  async function connect() {
    if (stopped) return;
    await drainSaves();
    if (stopped) return;
    const { state, saveCreds } = await useMultiFileAuthState(directory);
    activeAuth = { state, saveCreds };
    if (stopped) return;
    const versionOptions = await resolveVersion();
    if (stopped || finishing) return;
    const socket = makeWASocket({
      ...versionOptions,
      auth: state,
      logger: silentLogger,
      // Mac OS + full history selects the rejected DARWIN handshake in Baileys 6.7.24.
      browser: Browsers.ubuntu('Chrome'),
      syncFullHistory: true,
      markOnlineOnConnect: false,
      printQRInTerminal: false,
      generateHighQualityLinkPreview: false
    });
    activeSocket = socket;
    socket.ev.on('creds.update', update => {
      if (stopped || activeSocket !== socket) return;
      queueSave(state, saveCreds, update);
    });
    socket.ev.on('messaging-history.set', event => {
      if (stopped || finishing || activeSocket !== socket) return;
      tracker.record(event);
      print(`[SYNC] Chats: ${tracker.chats} | Contacts: ${tracker.contacts} | Messages: ${tracker.messages} | Batches: ${tracker.events}`);
    });
    socket.ev.on('connection.update', update => {
      if (stopped || finishing || activeSocket !== socket) return;
      if (update.qr && update.qr !== lastShownQr) {
        lastShownQr = update.qr;
        print(`\n[AMNI] Session: ${name}`);
        print('[AMNI] On phone: WhatsApp → Linked devices → Link a device → Scan');
        qrcode.generate(update.qr, { small: true });
        print('[AMNI] If QR expires, a refreshed QR will appear here.');
      }
      if (update.connection === 'open') {
        connectedAt = Date.now();
        retries = 0;
        print('\n[AMNI] ✅ Connected to WhatsApp. Checking initial history sync...');
        print('[AMNI] Initial sync is asynchronous. Large accounts may take longer.');
      }
      if (update.connection !== 'close') return;
      activeSocket = null;
      connectedAt = 0;
      const reason = update.lastDisconnect?.error?.output?.statusCode;
      if (reason === DisconnectReason.loggedOut && logoutResets++ === 0) {
        print('[AMNI] Logged out. Clearing old session files and database for fresh QR pairing...');
        clearTimeout(retryTimer);
        void (async () => {
          await drainSaves();
          await resetSession(path.dirname(options.authRoot || authRoot), name, null, options.authRoot || authRoot);
          activeAuth = null;
          firstAttemptAt = Date.now();
          lastShownQr = '';
          retries = 0;
          await connect();
        })().catch(error => void finish(error));
        return;
      }
      if ([DisconnectReason.loggedOut, DisconnectReason.badSession, DisconnectReason.connectionReplaced, DisconnectReason.multideviceMismatch, DisconnectReason.forbidden].filter(v => v !== undefined).includes(reason)) {
        void finish(new Error(`WhatsApp stopped this session (status: ${reason}). No credentials were deleted.`));
        return;
      }
      // On initial pairing Baileys normally requests a socket restart (515).
      if (++retries > 8) {
        void finish(new Error(`Connection failed after 8 retries (status: ${reason ?? 'unknown'}).`));
        return;
      }
      const wait = reason === DisconnectReason.restartRequired ? 600 : Math.min(12000, retries * 2000);
      print(`[AMNI] Reconnecting in ${Math.round(wait / 1000)}s (reason: ${reason ?? 'unknown'})...`);
      clearTimeout(retryTimer);
      retryTimer = setTimeout(() => {
        if (stopped) return;
        void connect().catch(err => void finish(err));
      }, wait);
    });
  }

  monitor = setInterval(() => {
    if (stopped) return;
    if (!connectedAt && Date.now() - firstAttemptAt > MAX_QR_WAIT_MS) {
      void finish(new Error('QR pairing timed out. Run node qr.js again to retry.'));
      return;
    }
    if (!connectedAt) return;
    const reason = tracker.ready(Date.now(), connectedAt);
    if (!reason) return;
    if (reason === 'history-idle') print('[AMNI] ✅ Initial history batches have become idle.');
    else print('[AMNI] ⚠️ Sync wait limit reached; WhatsApp may continue syncing after AMNI starts.');
    void finish();
  }, options.monitorIntervalMs || 1000);

  try {
    print(`[AMNI] Waiting for QR session "${name}"...`);
    await connect();
    await done;
    print(`[AMNI] ✅ Session credentials saved securely at data/auth/${name}/`);
  } catch (error) {
    try { await cleanup(); } catch {}
    throw error;
  } finally {
    process.removeListener('SIGINT', signalHandler);
    process.removeListener('SIGTERM', signalHandler);
  }
}

async function main(argv = process.argv.slice(2)) {
  if (argv.some(a => a === '--help' || a === '-h')) {
    print('Usage: node qr.js [session-name] [--reset] [--start]');
    print('--reset: delete this session auth and shared settings before fresh pairing. Stop the bot first.');
    print('Examples: node qr.js | node qr.js second | node qr.js main --start');
    return;
  }
  const allowed = argv.filter(a => !['--start', '--reset'].includes(a));
  if (allowed.length > 1 || argv.some(a => a.startsWith('--') && !['--start', '--reset'].includes(a))) {
    throw new Error('Usage: node qr.js [session-name] [--reset] [--start]');
  }
  const name = validateName(allowed[0] || 'main');
  const autostart = argv.includes('--start');
  const envPath = await ensureEnv();
  const directory = path.join(authRoot, name);
  if (argv.includes('--reset')) {
    await resetSession(path.join(root, 'data'), name);
    print(`[AMNI] Cleared session "${name}" and shared settings. Starting fresh pairing...`);
  }
  if (await existingAuth(directory)) print(`[AMNI] Checking saved session "${name}" with WhatsApp...`);
  await pairSession(name);
  const sessions = await registerSession(envPath, name);
  print(`[AMNI] Configured sessions: ${sessions.join(', ')}`);
  if (autostart) process.exitCode = await startBot();
  else print('[AMNI] Ready! Start AMNI with: npm start');
}

if (require.main === module) main().catch(error => {
  console.error('[AMNI] Session creator failed:', error.message);
  process.exitCode = 1;
});
module.exports = { main, pairSession, existingAuth };
