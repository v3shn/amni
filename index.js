'use strict';
const { loadConfig } = require('./lib/config');
const createLogger = require('./lib/logger');
const { Store } = require('./lib/db/store');
const { Registry } = require('./lib/registry');
const { loadPlugins } = require('./lib/plugins');
const { SessionManager } = require('./lib/sessions');
const { createWebhook } = require('./lib/webhook');
const { startApi } = require('./lib/api');
const path = require('node:path');

async function main({ config: suppliedConfig, sessionOptions } = {}) {
  const config = suppliedConfig || loadConfig();
  const logger = createLogger(config.logLevel);
  require('./lib/signal-logs').quietSignalLogs(logger);
  const store = await new Store(path.join(config.dataDir, 'settings.json')).init();
  const registry = new Registry();
  require('./lib').bindRegistry(registry);
  const deps = { config, store, registry, logger, webhook: createWebhook(config) };
  loadPlugins(registry, deps);
  const manager = new SessionManager(deps, sessionOptions);
  const server = await startApi(config, manager, logger);
  logger.info({ bot: config.name, developer: config.creator, commands: registry.list().length, sessions: config.sessions }, 'Starting AMNI');
  try { await manager.start(); } catch (error) {
    await manager.close();
    if (server) await new Promise(resolve => server.close(resolve));
    throw error;
  }
  let stopping = false;
  const shutdown = async signal => {
    if (stopping) return;
    stopping = true;
    process.removeListener('SIGINT', interrupt);
    process.removeListener('SIGTERM', terminate);
    logger.info({ signal }, 'Shutting down AMNI');
    await manager.close();
    if (server) await new Promise(resolve => server.close(resolve));
    process.exitCode = 0;
  };
  const interrupt = () => void shutdown('SIGINT');
  const terminate = () => void shutdown('SIGTERM');
  process.once('SIGINT', interrupt);
  process.once('SIGTERM', terminate);
  return { manager, server, shutdown, registry };
}
if (require.main === module) main().catch(() => { console.error('AMNI startup failed. Check configuration and installed dependencies.'); process.exitCode = 1; });
module.exports = { main };
