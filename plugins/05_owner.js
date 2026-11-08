'use strict';
const { parseNumbers, createOwnerUpdater } = require('../lib/owners');
module.exports = ({ bot, config, store }) => {
  const addOwners = createOwnerUpdater(config);
  bot({ pattern: 'setsudo ?(.*)', desc: 'Add full owners by number or quoted reply', type: 'owner', ownerOnly: true }, async (ctx, input) => {
    // Keep a guard here as well as in the dispatcher: this grants full owner access.
    if (!ctx.isOwner) return ctx.reply('Only existing owners can add sudo users.');
    let numbers;
    try {
      if (String(input || '').trim()) numbers = parseNumbers(input);
      else {
        const jid = ctx.reply_message?.jid;
        if (!jid) return ctx.reply(`Use ${config.prefix}setsudo 919111111111,919222222222 or reply to a user's message with ${config.prefix}setsudo.`);
        if (!/^[1-9]\d*(?::\d+)?@s\.whatsapp\.net$/.test(jid)) {
          return ctx.reply('The quoted sender has no phone number available. Use .setsudo with their country-code phone number.');
        }
        numbers = parseNumbers(jid.split('@')[0].split(':')[0]);
      }
    } catch (error) { return ctx.reply(error.message); }
    try { await addOwners(numbers); }
    catch { return ctx.reply('Could not save OWNER_NUMBERS to .env. Check file permissions; sudo access was not changed.'); }
    return ctx.reply(`Added sudo: ${numbers.join(', ')}\nFull owner access is active now and saved in .env. No restart needed.`);
  });
  bot({ pattern: 'owner ?(.*)', desc: 'Show the bot developer', type: 'owner' }, async ctx => ctx.reply(`Developed by *${config.creator}* ✨\nBot: *${config.name}*`));
  bot({ pattern: 'settings ?(.*)', desc: 'View current bot configuration', type: 'owner', ownerOnly: true }, async ctx => {
    const group = ctx.isGroup ? store.group(ctx.jid) : null;
    return ctx.reply(`*${config.name} Settings*\nPrefix: ${config.prefix}\nMode: ${config.publicMode ? 'Public' : 'Private'}\nSession: ${ctx.session}\nAPI: ${config.apiEnabled ? 'Enabled' : 'Disabled'}${group ? `\nAnti-link: ${group.antilink}\nWelcome: ${group.welcome ? 'on' : 'off'}\nGoodbye: ${group.goodbye ? 'on' : 'off'}` : ''}`);
  });
};
