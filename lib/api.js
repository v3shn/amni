'use strict';
const express = require('express');
const crypto = require('node:crypto');
const { toJid } = require('./utils');
const safeEqual = (a, b) => {
  const lhs = Buffer.from(a || ''); const rhs = Buffer.from(b || '');
  return lhs.length === rhs.length && crypto.timingSafeEqual(lhs, rhs);
};
function makeApp(config, manager, logger) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '64kb' }));
  app.get('/health', (_, res) => res.json({ status: 'ok', bot: config.name, version: require('../package.json').version }));
  let bucketStart = Date.now(); let requests = 0;
  app.use('/api', (req, res, next) => {
    if (!config.apiKey || !safeEqual(req.get('x-api-key'), config.apiKey)) return res.status(401).json({ error: 'Unauthorized' });
    if (Date.now() - bucketStart > 60_000) { requests = 0; bucketStart = Date.now(); }
    if (++requests > 90) return res.status(429).json({ error: 'Rate limit exceeded' });
    next();
  });
  app.get('/api/sessions', (_, res) => res.json({ count: manager.sessions.size, sessions: manager.status() }));
  app.post('/api/send', async (req, res) => {
    try {
      const { to, type = 'text', text, session } = req.body || {};
      if (type !== 'text') return res.status(400).json({ error: 'AMNI v1 API supports text messages only' });
      if (typeof text !== 'string' || !text.trim() || text.length > 5000) return res.status(400).json({ error: 'text must be 1–5000 characters' });
      const jid = toJid(to);
      const entry = manager.get(session || config.sessions[0]);
      if (!entry || !entry.connected || !entry.sock) return res.status(503).json({ error: 'Session not connected' });
      const sent = await entry.sock.sendMessage(jid, { text });
      return res.json({ status: 200, id: sent?.key?.id || null, session: entry.name });
    } catch (error) {
      logger.warn({ err: error.message }, 'API send failed');
      return res.status(400).json({ error: error.message });
    }
  });
  app.use((error, _req, res, _next) => {
    res.status(error.status || 400).json({ error: 'Invalid request' });
  });
  return app;
}
async function startApi(config, manager, logger) {
  if (!config.apiEnabled) return null;
  if (!config.apiKey || config.apiKey.length < 16) throw Error('Set an API_KEY of at least 16 characters before enabling API_MODE');
  const app = makeApp(config, manager, logger);
  const server = await new Promise((resolve, reject) => {
    const listener = app.listen(config.port, config.apiHost, () => resolve(listener));
    listener.on('error', reject);
  });
  logger.info({ host: config.apiHost, port: config.port }, 'AMNI API listening');
  return server;
}
module.exports = { makeApp, startApi, safeEqual };
