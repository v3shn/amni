'use strict';
const os = require('node:os');
const prettyUptime = seconds => `${Math.floor(seconds / 86400)}d ${Math.floor(seconds % 86400 / 3600)}h ${Math.floor(seconds % 3600 / 60)}m`;
module.exports = ({ bot, registry, config }) => {
  bot({ pattern: 'ping ?(.*)', desc: 'Check bot response time', type: 'general' }, async ctx => {
    const started = Date.now();
    const sent = await ctx.reply('📶 Pinging server...');
    const latency = Date.now() - started;
    await ctx.sock.sendMessage(ctx.jid, { text: `📶 Latency: ${latency}ms`, edit: sent.key });
  });
  bot({ pattern: 'alive ?(.*)', desc: 'Show online status', type: 'general' }, async ctx =>
    ctx.reply(`*${config.name}* is alive ✅\nDeveloper: ${config.creator}\nSession: ${ctx.session}\nUptime: ${prettyUptime(process.uptime())}`));
  bot({ pattern: 'uptime ?(.*)', desc: 'Show runtime uptime', type: 'general' }, async ctx => ctx.reply(`⏱ ${prettyUptime(process.uptime())}`));
  bot({ pattern: 'system ?(.*)', desc: 'Display basic system stats', type: 'general', ownerOnly: true }, async ctx => ctx.reply(
    `*AMNI SYSTEM*\nNode: ${process.version}\nOS: ${os.platform()} ${os.arch()}\nRAM used: ${Math.round(process.memoryUsage().rss / 1024 / 1024)} MB\nUptime: ${prettyUptime(process.uptime())}`));
  bot({ pattern: 'menu ?(.*)', desc: 'List bot commands', type: 'general' }, async (ctx, category) => {
    const groups = new Map();
    for (const cmd of registry.list()) {
      if (!groups.has(cmd.type)) groups.set(cmd.type, []);
      groups.get(cmd.type).push(cmd.name);
    }
    let out = `╭── *${config.name}* ──╮\n│ Developer: ${config.creator}\n│ Prefix: ${config.prefix}\n│ Commands: ${registry.list().length}\n╰──────────────╯`;
    for (const [group, names] of [...groups].sort()) {
      if (category && category.toLowerCase() !== group) continue;
      out += `\n\n*${group.toUpperCase()}*\n${names.map(name => '• ' + config.prefix + name).join('\n')}`;
    }
    return ctx.reply(out);
  });
  bot({ pattern: 'help ?(.*)', desc: 'Help for a command', type: 'general' }, async (ctx, name) => {
    if (!name) return ctx.reply(`Use ${config.prefix}menu for commands or ${config.prefix}help ping for details.`);
    const command = registry.commands.get(name.toLowerCase());
    if (!command) return ctx.reply('Command not found.');
    return ctx.reply(`*${config.prefix}${command.name}*\n${command.desc || 'No description'}\nCategory: ${command.type}${command.ownerOnly ? '\nOwner only' : ''}`);
  });
};
