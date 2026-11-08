'use strict';
module.exports = ({ bot }) => {
  bot({ pattern: 'echo ?(.*)', desc: 'Echo a message', type: 'tools' }, async (ctx, text) =>
    ctx.reply(text || 'Usage: .echo something'));
  bot({ pattern: 'jid ?(.*)', desc: 'Show chat and sender JIDs', type: 'tools' }, async ctx =>
    ctx.reply(`Chat JID: ${ctx.jid}\nSender JID: ${ctx.sender}\nSession: ${ctx.session}`));
  bot({ pattern: 'whoami ?(.*)', desc: 'Show your sender information', type: 'tools' }, async ctx =>
    ctx.reply(`Name: ${ctx.pushName}\nJID: ${ctx.sender}\nOwner: ${ctx.isOwner ? 'yes' : 'no'}`));
  bot({ pattern: 'say ?(.*)', desc: 'Send a bot text reply', type: 'tools', ownerOnly: true }, async (ctx, text) => {
    if (!text) return ctx.reply('Usage: .say your text');
    return ctx.sock.sendMessage(ctx.jid, { text });
  });
};
