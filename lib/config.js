'use strict';
const path = require('node:path');
const fs = require('node:fs');
const dotenv = require('dotenv');
const { parseProviders } = require('./downloader');
const root = path.resolve(__dirname, '..');
const envFile = fs.existsSync(path.join(root, '.env')) ? '.env' : 'config.env';
dotenv.config({ path: path.join(root, envFile), quiet: true });
const yes = (value, fallback = false) => value === undefined ? fallback : /^(true|yes|1|on)$/i.test(String(value));
const csv = value => String(value || '').split(',').map(s => s.trim()).filter(Boolean);
const sessionName = name => /^[a-zA-Z0-9_-]{1,32}$/.test(name);
function loadConfig(env = process.env) {
  const sessions = [...new Set(csv(env.SESSIONS || 'main'))];
  if (!sessions.length || !sessions.every(sessionName)) throw Error('SESSIONS must contain safe names separated by commas');
  const mode = String(env.API_MODE || 'false').toLowerCase();
  if (!['false', 'true', 'only'].includes(mode)) throw Error('API_MODE must be false, true, or only');
  const prefix = String(env.PREFIX || '.');
  if (prefix.length > 8 || !prefix.length) throw Error('PREFIX must contain 1–8 characters');
  const port = Number(env.PORT || 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('PORT must be 1–65535');
  const pairing = Object.fromEntries(csv(env.PAIRING_NUMBERS).map(item => {
    const colon = item.indexOf(':');
    if (colon < 1) throw Error('PAIRING_NUMBERS must use session:countrycodenumber');
    return [item.slice(0, colon), item.slice(colon + 1)];
  }));
  if (env.PAIRING_NUMBER) pairing[sessions[0]] = env.PAIRING_NUMBER;
  for (const [name, number] of Object.entries(pairing)) {
    if (!sessions.includes(name) || !/^\d{7,15}$/.test(number)) throw Error('Invalid PAIRING_NUMBERS configuration for ' + name);
  }
  const downloadMaxMb = Number(env.DOWNLOAD_MAX_MB || 45);
  if (!Number.isFinite(downloadMaxMb) || downloadMaxMb < 1 || downloadMaxMb > 100) throw Error('DOWNLOAD_MAX_MB must be 1–100');
  let downloadProviders = [];
  if (env.DOWNLOADER_PROVIDERS_JSON) downloadProviders = parseProviders(env.DOWNLOADER_PROVIDERS_JSON);
  else if (env.DOWNLOADER_PROVIDERS_FILE) {
    const file = path.resolve(root, env.DOWNLOADER_PROVIDERS_FILE);
    downloadProviders = parseProviders(fs.readFileSync(file, 'utf8'));
  }
  const localYtDlp = path.join(root, '.cache', 'tools', process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp');
  const ytDlpBinary = (!env.YT_DLP_BINARY || env.YT_DLP_BINARY === 'yt-dlp') && fs.existsSync(localYtDlp)
    ? localYtDlp : env.YT_DLP_BINARY || 'yt-dlp';
  return Object.freeze({
    name: env.BOT_NAME || 'AMNI',
    creator: 'v3shn',
    prefix,
    owners: new Set(csv(env.OWNER_NUMBERS).map(x => x.replace(/\D/g, ''))),
    sessions,
    pairing,
    publicMode: yes(env.PUBLIC_MODE),
    selfCommands: yes(env.ALLOW_SELF_COMMANDS, true),
    antiDelete: yes(env.ANTI_DELETE, true),
    logLevel: env.LOG_LEVEL || 'info',
    mode,
    apiEnabled: mode !== 'false',
    botEnabled: mode !== 'only',
    apiKey: env.API_KEY || '',
    apiHost: env.API_HOST || '127.0.0.1',
    port,
    webhookUrl: env.WEBHOOK_URL || '',
    webhookSecret: env.WEBHOOK_SECRET || '',
    root,
    dataDir: path.join(root, 'data'),
    downloadProviders,
    downloadMaxBytes: Math.round(downloadMaxMb * 1024 * 1024),
    ytDlpBinary
  });
}
module.exports = { loadConfig, csv, yes };
