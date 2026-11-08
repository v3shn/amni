'use strict';
const { Downloader } = require('../lib/downloader');

function pickInput(ctx, match) { return String(match || ctx.reply_message?.text || '').trim(); }
function firstLink(value) { return String(value || '').match(/https:\/\/[^\s<>]+/i)?.[0] || ''; }

module.exports = ({ bot, registry, config, logger }) => {
  const downloader = new Downloader({
    providers: config.downloadProviders || [],
    maxBytes: config.downloadMaxBytes || 45 * 1024 * 1024,
    binary: config.ytDlpBinary || 'yt-dlp',
    logger
  });
  const searches = new Map();
  const selectionKey = (ctx, id) => JSON.stringify([ctx.session, ctx.jid, id]);
  registry.videoSelection = async ctx => {
    const key = selectionKey(ctx, ctx.reply_message.id);
    const pending = searches.get(key);
    if (!pending) return false;
    if (pending.sender !== ctx.sender) return false;
    if (Date.now() - pending.created > 10 * 60 * 1000) {
      searches.delete(key);
      await ctx.reply(`Search expired. Run ${config.prefix}video <title> again.`);
      return true;
    }
    const index = Number(ctx.text.trim()) - 1;
    if (!Number.isInteger(index) || index < 0 || index >= pending.results.length) {
      await ctx.reply(`Reply with a number from 1 to ${pending.results.length}.`);
      return true;
    }
    searches.delete(key);
    await deliver(ctx, 'youtube', 'video', pending.results[index].url);
    return true;
  };
  async function video(ctx, input) {
    const text = pickInput(ctx, input);
    if (!text) return ctx.reply(`Usage: ${config.prefix}video <YouTube URL or search phrase>`);
    if (firstLink(text)) return deliver(ctx, 'youtube', 'video', text);
    try {
      const results = await downloader.search(text);
      if (!results.length) return ctx.reply('No matching YouTube videos found.');
      const list = results.map((result, i) => `${i + 1}. ${result.title}`).join('\n\n');
      const sent = await ctx.reply(`YouTube results:\n\n${list}\n\nReply to this message with a number (e.g. 2) to download. Expires in 10 minutes.`);
      for (const [key, value] of searches) if (Date.now() - value.created > 10 * 60 * 1000) searches.delete(key);
      if (searches.size >= 200) searches.delete(searches.keys().next().value);
      searches.set(selectionKey(ctx, sent.key.id), { sender: ctx.sender, results, created: Date.now() });
    } catch (error) { return ctx.reply(`Search failed: ${error.message.slice(0, 250)}`); }
  }
  async function deliver(ctx, platform, kind, input) {
    const url = firstLink(input);
    if (!url) return ctx.reply(`Usage: ${config.prefix}${platform === 'instagram' ? 'insta' : (kind === 'audio' ? 'yta' : 'ytv')} https://${platform === 'instagram' ? 'www.instagram.com/reel/...' : 'youtu.be/...'}`);
    try {
      await ctx.react('⏳').catch(() => {});
      const media = await downloader.download(platform, url, kind);
      const isAudio = media.mime.startsWith('audio/');
      const isImage = media.mime.startsWith('image/');
      const payload = isAudio ? { audio: media.buffer, mimetype: media.mime, fileName: media.fileName }
        : isImage ? { image: media.buffer, caption: `AMNI • ${media.provider}` }
        : { video: media.buffer, mimetype: media.mime, caption: `AMNI • ${media.provider}` };
      await ctx.sock.sendMessage(ctx.jid, payload, { quoted: ctx.raw });
      await ctx.react('✅').catch(() => {});
    } catch (error) {
      logger?.warn?.({ platform, kind, reason: error.message }, 'Download command failed');
      await ctx.react('❌').catch(() => {});
      return ctx.reply(`Download failed: ${error.message.slice(0, 450)}`);
    }
  }
  bot({ pattern: 'insta ?(.*)', desc: 'Download a public Instagram Reel or post', type: 'download' }, (ctx, input) => deliver(ctx, 'instagram', 'video', pickInput(ctx, input)));
  bot({ pattern: 'instagram ?(.*)', desc: 'Alias for insta', type: 'download' }, (ctx, input) => deliver(ctx, 'instagram', 'video', pickInput(ctx, input)));
  bot({ pattern: 'ytv ?(.*)', desc: 'Search or download a YouTube video up to 720p', type: 'download' }, video);
  bot({ pattern: 'video ?(.*)', desc: 'Search YouTube and reply with a number to download', type: 'download' }, video);
  bot({ pattern: 'yta ?(.*)', desc: 'Download YouTube audio as MP3', type: 'download' }, (ctx, input) => deliver(ctx, 'youtube', 'audio', pickInput(ctx, input)));
  bot({ pattern: 'song ?(.*)', desc: 'Download YouTube audio as MP3', type: 'download' }, async (ctx, input) => {
    const text = pickInput(ctx, input);
    if (!text) return ctx.reply(`Usage: ${config.prefix}song <YouTube URL or search phrase>`);
    if (firstLink(text)) return deliver(ctx, 'youtube', 'audio', text);
    try {
      const hits = await downloader.search(text);
      if (!hits.length) return ctx.reply('No matching YouTube result.');
      return deliver(ctx, 'youtube', 'audio', hits[0].url);
    } catch (err) { return ctx.reply(`Search failed: ${err.message.slice(0, 250)}`); }
  });
  bot({ pattern: 'yts ?(.*)', desc: 'Search YouTube (top five results)', type: 'search' }, async (ctx, input) => {
    const phrase = pickInput(ctx, input);
    if (!phrase) return ctx.reply(`Usage: ${config.prefix}yts <query>`);
    try {
      const results = await downloader.search(phrase);
      if (!results.length) return ctx.reply('No results found.');
      return ctx.reply(results.map((r, i) => `${i + 1}. *${r.title}*\n${r.url}`).join('\n\n'));
    } catch (err) { return ctx.reply(`Search failed: ${err.message.slice(0, 250)}`); }
  });
};
