'use strict';
const { numberOf } = require('./utils');
const flood = new Map();
const hasLink = text => /(?:https?:\/\/)?(?:chat\.whatsapp\.com\/[\w-]+|(?:www\.)?[\w-]+\.(?:com|net|org|in|io|gg|me)(?:\/\S*)?)/i.test(text || '');
const isAdmin = (participants, jid) => participants.some(p => (p.id === jid || numberOf(p.id) === numberOf(jid)) && !!p.admin);
async function groupAdminState(ctx) {
  if (!ctx.isGroup) return { senderAdmin: false, botAdmin: false, participants: [] };
  const { participants } = await ctx.sock.groupMetadata(ctx.jid);
  return {
    participants,
    senderAdmin: ctx.isOwner || isAdmin(participants, ctx.sender),
    botAdmin: isAdmin(participants, ctx.sock.user?.id || '')
  };
}
async function moderate(ctx, store, logger) {
  if (!ctx.isGroup || ctx.fromMe || !ctx.text) return false;
  const settings = store.group(ctx.jid);
  const hasBlockedWord = settings.antiwords?.enabled && (settings.antiwords.words || []).some(word => word && ctx.text.toLowerCase().includes(word.toLowerCase()));
  const hasBlockedLink = settings.antilink !== 'off' && hasLink(ctx.text);
  const floodMode = settings.antispam || 'off';
  let flooding = false;
  if (floodMode !== 'off') {
    const key = `${ctx.session}:${ctx.jid}:${ctx.sender}`;
    const now = Date.now();
    const timestamps = (flood.get(key) || []).filter(t => now - t < 10_000);
    timestamps.push(now);
    flood.set(key, timestamps);
    flooding = timestamps.length >= 6;
    if (flood.size > 2000) {
      for (const [k, times] of flood) if (now - times.at(-1) > 10_000) flood.delete(k);
    }
    if (flooding) flood.delete(key);
  }
  if (!hasBlockedWord && !hasBlockedLink && !flooding) return false;
  let admins;
  try { admins = await groupAdminState(ctx); } catch (error) { logger.warn({ err: error.message }, 'Group admin lookup failed'); return false; }
  if (admins.senderAdmin) return false;
  if (!admins.botAdmin) { logger.warn({ jid: ctx.jid }, 'Moderation requires AMNI to be group admin'); return false; }
  if (hasBlockedWord || flooding) {
    await ctx.sock.sendMessage(ctx.jid, { delete: ctx.raw.key });
    const reason = hasBlockedWord ? 'Blocked word' : 'Flood/spam';
    if (flooding && floodMode === 'kick') await ctx.sock.groupParticipantsUpdate(ctx.jid, [ctx.sender], 'remove');
    else await ctx.reply(`⚠️ ${reason} detected; please follow group rules.`);
    return true;
  }
  if (settings.antilink === 'warn') {
    const count = await store.warn(ctx.jid, ctx.sender);
    await ctx.reply(`⚠️ Links are not allowed. Warning ${count}/3.`);
    if (count >= 3) {
      await ctx.sock.groupParticipantsUpdate(ctx.jid, [ctx.sender], 'remove');
      await store.clearWarn(ctx.jid, ctx.sender);
    }
  } else {
    await ctx.sock.sendMessage(ctx.jid, { delete: ctx.raw.key });
    if (settings.antilink === 'kick') await ctx.sock.groupParticipantsUpdate(ctx.jid, [ctx.sender], 'remove');
  }
  return true;
}
module.exports = { hasLink, isAdmin, groupAdminState, moderate };
