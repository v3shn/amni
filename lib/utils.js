'use strict';
const { getContentType } = require('@whiskeysockets/baileys');
const numberOf = jid => String(jid || '').split('@')[0].split(':')[0].replace(/\D/g, '');
const toJid = input => {
  const val = String(input || '').trim();
  if (/^[0-9-]{8,30}@g\.us$/.test(val)) return val;
  const num = val.replace(/\D/g, '');
  if (!/^\d{7,15}$/.test(num)) throw Error('Invalid recipient: use country code + number, or a group JID');
  return `${num}@s.whatsapp.net`;
};
function unwrap(content) {
  let value = content || {};
  for (let i = 0; i < 4; i++) {
    const type = getContentType(value);
    if (type === 'ephemeralMessage') value = value.ephemeralMessage.message || {};
    else if (type === 'viewOnceMessage') value = value.viewOnceMessage.message || {};
    else if (type === 'viewOnceMessageV2') value = value.viewOnceMessageV2.message || {};
    else if (type === 'documentWithCaptionMessage') value = value.documentWithCaptionMessage.message || {};
    else break;
  }
  return value;
}
function textOf(msg) {
  const message = unwrap(msg?.message);
  return message.conversation || message.extendedTextMessage?.text || message.imageMessage?.caption || message.videoMessage?.caption || message.buttonsResponseMessage?.selectedButtonId || message.listResponseMessage?.singleSelectReply?.selectedRowId || '';
}
function mentionTargets(ctx, arg) {
  const mentions = ctx.message?.extendedTextMessage?.contextInfo?.mentionedJid || [];
  const quoted = ctx.message?.extendedTextMessage?.contextInfo?.participant;
  const direct = String(arg || '').match(/\d{7,15}/g) || [];
  return [...new Set([...mentions, ...(quoted ? [quoted] : []), ...direct.map(n => `${n}@s.whatsapp.net`)])];
}
module.exports = { numberOf, toJid, unwrap, textOf, mentionTargets };
