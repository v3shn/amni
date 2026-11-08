'use strict';
const sharp = require('sharp');
const { downloadMediaMessage, getContentType } = require('@whiskeysockets/baileys');
const { unwrap } = require('../lib/utils');

function findQuoted(ctx) {
  const message = ctx.message;
  const type = getContentType(message);
  const context = message?.[type]?.contextInfo;
  if (!context?.quotedMessage) return { content: message, key: ctx.raw.key };
  return {
    content: unwrap(context.quotedMessage),
    key: {
      remoteJid: ctx.jid,
      id: context.stanzaId,
      participant: context.participant,
      fromMe: false
    }
  };
}
module.exports = ({ bot, logger }) => {
  bot({ pattern: 'sticker ?(.*)', desc: 'Reply to an image to make a sticker', type: 'media' }, async ctx => {
    const { content, key } = findQuoted(ctx);
    if (!content.imageMessage) return ctx.reply('Reply to an image with .sticker');
    const downloaded = await downloadMediaMessage({ key, message: content }, 'buffer', {}, { logger, reuploadRequest: ctx.sock.updateMediaMessage });
    if (downloaded.length > 15 * 1024 * 1024) return ctx.reply('Image exceeds 15 MB.');
    const sticker = await sharp(downloaded, { limitInputPixels: 4096 * 4096 }).resize(512, 512, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } }).webp({ quality: 85 }).toBuffer();
    await ctx.sock.sendMessage(ctx.jid, { sticker }, { quoted: ctx.raw });
  });
  bot({ pattern: 'toimage ?(.*)', desc: 'Reply to a sticker to make an image', type: 'media' }, async ctx => {
    const { content, key } = findQuoted(ctx);
    if (!content.stickerMessage) return ctx.reply('Reply to a sticker with .toimage');
    const downloaded = await downloadMediaMessage({ key, message: content }, 'buffer', {}, { logger, reuploadRequest: ctx.sock.updateMediaMessage });
    const png = await sharp(downloaded, { limitInputPixels: 4096 * 4096 }).png().toBuffer();
    await ctx.sock.sendMessage(ctx.jid, { image: png, caption: 'AMNI • v3shn' }, { quoted: ctx.raw });
  });
};
