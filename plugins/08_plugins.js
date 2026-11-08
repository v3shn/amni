'use strict';
const path = require('node:path');
const { ExternalPlugins } = require('../lib/external-plugins');

module.exports = ({ bot, config }) => {
  const manager = new ExternalPlugins(config.dataDir || path.join(config.root || path.resolve(__dirname, '..'), 'data'));
  bot({ pattern: 'plugin ?(.*)', desc: 'Install a trusted JavaScript plugin from GitHub Gist', type: 'owner', ownerOnly: true }, async (ctx, input) => {
    if (!ctx.isOwner) return ctx.reply('Only owners can install plugins.');
    if (!input) return ctx.reply(`Usage: ${config.prefix}plugin <GitHub Gist link>\nOnly install trusted code: plugins have full access to bot files and credentials.`);
    try {
      const name = await manager.install(input.trim());
      return ctx.reply(`Installed: ${name}\nRestart the bot to load it. External plugins run with full bot permissions.`);
    } catch (error) { return ctx.reply(`Plugin install failed: ${error.message.slice(0, 220)}`); }
  });
  bot({ pattern: 'plugins ?(.*)', desc: 'List installed external plugins', type: 'owner', ownerOnly: true }, async ctx => {
    if (!ctx.isOwner) return ctx.reply('Only owners can manage plugins.');
    const names = await manager.list();
    return ctx.reply(names.length ? `External plugins (saved files):\n${names.join('\n')}\n\nRestart after installing/removing plugins. Check startup warnings for load failures.` : 'No external plugins installed.');
  });
  bot({ pattern: 'removeplugin ?(.*)', desc: 'Remove an external plugin by name', type: 'owner', ownerOnly: true }, async (ctx, input) => {
    if (!ctx.isOwner) return ctx.reply('Only owners can remove plugins.');
    if (!input) return ctx.reply(`Usage: ${config.prefix}removeplugin <name from ${config.prefix}plugins>`);
    try {
      const name = await manager.remove(input.trim());
      return ctx.reply(`Removed: ${name}\nRestart the bot to stop its loaded commands.`);
    } catch (error) { return ctx.reply(`Plugin removal failed: ${error.message.slice(0, 220)}`); }
  });
};
