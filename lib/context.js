'use strict';
const { unwrap, textOf, numberOf } = require('./utils');
function createContext(sock, msg, config, session) {
  const jid = msg.key.remoteJid;
  const message = unwrap(msg.message);
  const isGroup = jid.endsWith('@g.us');
  const fromMe = !!msg.key.fromMe;
  const sender = isGroup ? (msg.key.participant || msg.participant || '') : (fromMe ? sock.user?.id || jid : jid);
  const owner = fromMe || config.owners.has(numberOf(sender));
  const type = Object.keys(message || {}).find(key => key.endsWith('Message'));
  const contextInfo = message?.[type]?.contextInfo || {};
  const quotedContent = contextInfo.quotedMessage ? unwrap(contextInfo.quotedMessage) : null;
  return {
    sock, client: sock, raw: msg, message, id: msg.key.id, jid, sender, isGroup, fromMe, isOwner: owner,
    mention: contextInfo.mentionedJid || [],
    reply_message: quotedContent ? { id: contextInfo.stanzaId, jid: contextInfo.participant, text: textOf({ message: quotedContent }), message: quotedContent } : null,
    text: textOf(msg), pushName: msg.pushName || 'User', session,
    config,
    send: (text, extra = {}) => sock.sendMessage(jid, { text: String(text), ...extra }, { quoted: msg }),
    reply: (text, extra = {}) => sock.sendMessage(jid, { text: String(text), ...extra }, { quoted: msg }),
    react: emoji => sock.sendMessage(jid, { react: { text: emoji, key: msg.key } })
  };
}
module.exports = { createContext };
