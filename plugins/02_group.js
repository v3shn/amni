'use strict';
const { groupAdminState } = require('../lib/moderation');
const { mentionTargets } = require('../lib/utils');
module.exports = ({ bot }) => {
  const moderator = { type: 'group', onlyGroup: true, adminOnly: true };
  async function requireBotAdmin(ctx) {
    const admins = await groupAdminState(ctx);
    if (!admins.botAdmin) { await ctx.reply('Make AMNI a group admin first.'); return false; }
    return true;
  }
  bot({ pattern: 'groupinfo ?(.*)', desc: 'View group information', type: 'group', onlyGroup: true }, async ctx => {
    const info = await ctx.sock.groupMetadata(ctx.jid);
    return ctx.reply(`*${info.subject}*\nMembers: ${info.participants.length}\nDescription: ${info.desc || '-'}\nID: ${info.id}`);
  });
  bot({ pattern: 'tagall ?(.*)', desc: 'Mention group participants', ...moderator }, async (ctx, input) => {
    const group = await ctx.sock.groupMetadata(ctx.jid);
    const participants = group.participants.map(p => p.id).slice(0, 250);
    const text = `${input || 'Attention everyone!'}\n${participants.map(x => '@' + x.split('@')[0]).join(' ')}`;
    await ctx.sock.sendMessage(ctx.jid, { text, mentions: participants });
  });
  bot({ pattern: 'kick ?(.*)', desc: 'Remove mentioned member or replied user', ...moderator }, async (ctx, input) => {
    if (!await requireBotAdmin(ctx)) return;
    const participants = (await ctx.sock.groupMetadata(ctx.jid)).participants;
    const users = mentionTargets(ctx, input).filter(id => participants.some(p => p.id === id && !p.admin));
    if (!users.length) return ctx.reply(`Mention a member: ${ctx.config.prefix}kick @number`);
    await ctx.sock.groupParticipantsUpdate(ctx.jid, users, 'remove');
    await ctx.reply(`Removed ${users.length} member(s).`);
  });
  bot({ pattern: 'promote ?(.*)', desc: 'Promote member to admin', ...moderator }, async (ctx, input) => {
    if (!await requireBotAdmin(ctx)) return;
    const users = mentionTargets(ctx, input);
    if (!users.length) return ctx.reply('Mention or reply to the target member.');
    await ctx.sock.groupParticipantsUpdate(ctx.jid, users, 'promote');
    await ctx.reply('Admin permissions updated.');
  });
  bot({ pattern: 'demote ?(.*)', desc: 'Demote a group admin', ...moderator }, async (ctx, input) => {
    if (!await requireBotAdmin(ctx)) return;
    const users = mentionTargets(ctx, input);
    if (!users.length) return ctx.reply('Mention or reply to the target member.');
    await ctx.sock.groupParticipantsUpdate(ctx.jid, users, 'demote');
    await ctx.reply('Admin permissions updated.');
  });
  bot({ pattern: 'mute ?(.*)', desc: 'Only admins can send messages', ...moderator }, async ctx => {
    if (!await requireBotAdmin(ctx)) return;
    await ctx.sock.groupSettingUpdate(ctx.jid, 'announcement');
    return ctx.reply('🔒 Group muted for non-admins.');
  });
  bot({ pattern: 'unmute ?(.*)', desc: 'Allow all group members to chat', ...moderator }, async ctx => {
    if (!await requireBotAdmin(ctx)) return;
    await ctx.sock.groupSettingUpdate(ctx.jid, 'not_announcement');
    return ctx.reply('🔓 Group unmuted.');
  });
  bot({ pattern: 'invite ?(.*)', desc: 'Show group invitation link', ...moderator }, async ctx => {
    if (!await requireBotAdmin(ctx)) return;
    const code = await ctx.sock.groupInviteCode(ctx.jid);
    return ctx.reply(`https://chat.whatsapp.com/${code}`);
  });
};
