'use strict';
const { mentionTargets } = require('../lib/utils');
module.exports = ({ bot, store }) => {
  const onlyGroup = { type: 'moderation', onlyGroup: true, adminOnly: true };
  bot({ pattern: 'antilink ?(.*)', desc: 'Anti-link: on/off/delete/warn/kick', ...onlyGroup }, async (ctx, input) => {
    const status = store.group(ctx.jid).antilink;
    const mode = input.toLowerCase();
    const value = { on: 'delete', off: 'off', delete: 'delete', warn: 'warn', kick: 'kick' }[mode];
    if (!value) return ctx.reply(`Anti-link is *${status}*\nUsage: ${ctx.config.prefix}antilink on|off|delete|warn|kick`);
    await store.setGroup(ctx.jid, { antilink: value });
    return ctx.reply(`Anti-link is now *${value}*.`);
  });
  bot({ pattern: 'welcome ?(.*)', desc: 'Toggle group welcome messages', ...onlyGroup }, async (ctx, input) => {
    if (!['on', 'off'].includes(input.toLowerCase())) return ctx.reply(`Welcome is ${store.group(ctx.jid).welcome ? 'on' : 'off'}. Usage: .welcome on|off`);
    await store.setGroup(ctx.jid, { welcome: input.toLowerCase() === 'on' });
    return ctx.reply(`Welcome ${input.toLowerCase()}.`);
  });
  bot({ pattern: 'goodbye ?(.*)', desc: 'Toggle group leave messages', ...onlyGroup }, async (ctx, input) => {
    if (!['on', 'off'].includes(input.toLowerCase())) return ctx.reply(`Goodbye is ${store.group(ctx.jid).goodbye ? 'on' : 'off'}. Usage: .goodbye on|off`);
    await store.setGroup(ctx.jid, { goodbye: input.toLowerCase() === 'on' });
    return ctx.reply(`Goodbye ${input.toLowerCase()}.`);
  });
  bot({ pattern: 'antispam ?(.*)', desc: 'Anti-spam: off/on/kick (6 messages per 10s)', ...onlyGroup }, async (ctx, input) => {
    const choice = { on: 'warn', warn: 'warn', kick: 'kick', off: 'off' }[input.toLowerCase()];
    if (!choice) return ctx.reply(`Anti-spam: ${store.group(ctx.jid).antispam}. Usage: .antispam on|off|kick`);
    await store.setGroup(ctx.jid, { antispam: choice });
    return ctx.reply(`Anti-spam: ${choice} (threshold: 6 messages in 10 seconds).`);
  });
  bot({ pattern: 'antiwords ?(.*)', desc: 'Manage blocked group words', ...onlyGroup }, async (ctx, input) => {
    const current = store.group(ctx.jid).antiwords;
    const [sub, ...parts] = input.trim().split(' ');
    const word = parts.join(' ').trim().toLowerCase();
    if (sub === 'on' || sub === 'off') {
      await store.setGroup(ctx.jid, { antiwords: { ...current, enabled: sub === 'on' } });
      return ctx.reply(`Anti-words ${sub}.`);
    }
    if (['add', 'remove'].includes(sub) && word.length > 0 && word.length < 60) {
      let words = current.words || [];
      words = sub === 'add' ? [...new Set([...words, word])].slice(0, 50) : words.filter(x => x !== word);
      await store.setGroup(ctx.jid, { antiwords: { ...current, words } });
      return ctx.reply(`Blocked words (${words.length}): ${words.join(', ') || 'none'}`);
    }
    return ctx.reply(`Anti-words: ${current.enabled ? 'on' : 'off'}\nBlocked: ${(current.words || []).join(', ') || 'none'}\nUsage: .antiwords add|remove WORD, .antiwords on|off`);
  });
  bot({ pattern: 'warn ?(.*)', desc: 'Warn member, 3 warnings removes (bot must be admin)', ...onlyGroup }, async (ctx, input) => {
    const targets = mentionTargets(ctx, input);
    if (!targets.length) return ctx.reply('Mention or reply to a member to warn.');
    const count = await store.warn(ctx.jid, targets[0]);
    await ctx.reply(`Warning ${count}/3 for @${targets[0].split('@')[0]}`, { mentions: targets.slice(0, 1) });
    if (count >= 3) {
      const info = await ctx.sock.groupMetadata(ctx.jid);
      const bot = info.participants.find(p => p.id.split('@')[0].split(':')[0] === ctx.sock.user.id.split('@')[0].split(':')[0]);
      if (!bot?.admin) return ctx.reply('AMNI must be group admin to remove this member.');
      const target = info.participants.find(p => p.id === targets[0]);
      if (target?.admin) return ctx.reply('Cannot remove another admin.');
      await ctx.sock.groupParticipantsUpdate(ctx.jid, [targets[0]], 'remove');
      await store.clearWarn(ctx.jid, targets[0]);
    }
  });
  bot({ pattern: 'resetwarn ?(.*)', desc: 'Clear member warning count', ...onlyGroup }, async (ctx, input) => {
    const targets = mentionTargets(ctx, input);
    if (!targets.length) return ctx.reply('Mention or reply to a member.');
    await store.clearWarn(ctx.jid, targets[0]);
    return ctx.reply('Warnings cleared.');
  });
};
