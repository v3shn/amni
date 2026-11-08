'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { groupAdminState, moderate } = require('./moderation');
const { createContext } = require('./context');

function loadPlugins(registry, dependencies) {
  const directory = path.resolve(__dirname, '../plugins');
  for (const file of fs.readdirSync(directory).filter(f => f.endsWith('.js')).sort()) {
    const register = require(path.join(directory, file));
    if (typeof register !== 'function') throw Error(`${file} must export a function`);
    register({ bot: registry.bot.bind(registry), registry, ...dependencies });
  }
  const external = dependencies.config.dataDir && path.join(dependencies.config.dataDir, 'plugins');
  if (!external || !fs.existsSync(external)) return;
  for (const file of fs.readdirSync(external).filter(f => /^[\w-]+\.js$/.test(f)).sort()) {
    const previous = new Map(registry.commands);
    try {
      const register = require(path.join(external, file));
      if (typeof register !== 'function' || register.constructor.name === 'AsyncFunction') throw Error('Plugin must export a synchronous registration function');
      register({ bot: registry.bot.bind(registry), registry, ...dependencies });
    } catch {
      registry.commands = previous;
      dependencies.logger.warn(`External plugin ${file} failed to load; remove or fix it.`);
    }
  }
}
async function handleMessage(sock, message, sessionName, dependencies) {
  const { config, store, logger, registry } = dependencies;
  if (!message?.message || !message?.key?.remoteJid || message.key.remoteJid === 'status@broadcast') return;
  const ctx = createContext(sock, message, config, sessionName);
  if (!ctx.fromMe && dependencies.webhook) dependencies.webhook(ctx).catch(err => logger.warn({ err: err.message }, 'Webhook failed'));
  if (!config.botEnabled) return;
  try {
    if (await moderate(ctx, store, logger)) return;
    if (ctx.fromMe && !config.selfCommands) return;
    if ((ctx.isOwner || config.publicMode) && registry.videoSelection && /^\d+$/.test(ctx.text.trim()) && ctx.reply_message?.id) {
      if (await registry.videoSelection(ctx)) return;
    }
    if (!ctx.text.startsWith(config.prefix)) return;
    const hit = registry.find(ctx.text.slice(config.prefix.length));
    if (!hit) return;
    const { cmd, match } = hit;
    if (!ctx.isOwner && !config.publicMode) return;
    if (cmd.ownerOnly && !ctx.isOwner) return ctx.reply('This command is available to bot owners only.');
    if (cmd.onlyGroup && !ctx.isGroup) return ctx.reply('Use this command in a group.');
    if (cmd.adminOnly && !ctx.isOwner) {
      const admins = await groupAdminState(ctx);
      if (!admins.senderAdmin) return ctx.reply('Group admin permission required.');
    }
    await cmd.handler(ctx, match, dependencies);
  } catch (error) {
    logger.error({ err: error, command: ctx.text.slice(0, 80), session: sessionName }, 'Message handling failed');
    if (ctx.isOwner) await ctx.reply(`AMNI error: ${error.message}`).catch(() => {});
  }
}
module.exports = { loadPlugins, handleMessage };
