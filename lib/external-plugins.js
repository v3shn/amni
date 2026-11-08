'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const vm = require('node:vm');
const Module = require('node:module');
const { safeFetch } = require('./downloader');

class ExternalPlugins {
  constructor(dataDir, fetchSource = safeFetch) {
    this.directory = path.join(dataDir, 'plugins');
    this.fetchSource = fetchSource;
  }
  async install(input) {
    let url = new URL(input);
    if (url.protocol !== 'https:' || url.username || url.password || url.port) throw Error('Use an HTTPS GitHub Gist link.');
    if (!['gist.github.com', 'gist.githubusercontent.com'].includes(url.hostname)) throw Error('Only GitHub Gist links are accepted.');
    if (url.hostname === 'gist.github.com') {
      const match = /^\/(?:[\w-]+\/)?([a-f0-9]{5,64})\/?$/i.exec(url.pathname);
      if (!match) throw Error('Use a Gist page link or the file raw link.');
      const metadata = await this.fetchSource(`https://api.github.com/gists/${match[1]}`, {
        maxBytes: 512 * 1024, timeout: 15000, headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'AMNI' }
      });
      let gist;
      try { gist = JSON.parse(metadata.body.toString('utf8')); }
      catch { throw Error('Could not read Gist information.'); }
      const files = Object.values(gist.files || {}).filter(file => /\.js$/i.test(file.filename || ''));
      if (gist.truncated || files.length !== 1) throw Error('Gist must contain one JavaScript file. For multiple files, use the specific raw file link.');
      url = new URL(files[0].raw_url);
    }
    if (url.protocol !== 'https:' || url.hostname !== 'gist.githubusercontent.com' || url.username || url.password || url.port || !/^\/[\w-]+\/[a-f0-9]+\/raw\//i.test(url.pathname)) {
      throw Error('Use a valid GitHub Gist raw file link.');
    }
    url.hash = '';
    const result = await this.fetchSource(url.href, { maxBytes: 128 * 1024, timeout: 15000 });
    const source = result.body.toString('utf8');
    if (!source.trim() || /^\s*</.test(source)) throw Error('URL returned a web page or empty file. Use the raw JavaScript URL.');
    try { new vm.Script(Module.wrap(source), { filename: 'external-plugin.js' }); }
    catch { throw Error('Plugin contains invalid JavaScript.'); }
    const base = path.posix.basename(url.pathname).replace(/\.js$/i, '').replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 40) || 'plugin';
    const name = `${base}-${crypto.createHash('sha256').update(url.href).digest('hex').slice(0, 10)}.js`;
    await fs.mkdir(this.directory, { recursive: true, mode: 0o700 });
    try { await fs.writeFile(path.join(this.directory, name), source, { flag: 'wx', mode: 0o600 }); }
    catch (error) {
      if (error.code === 'EEXIST') throw Error('This plugin is already installed. Remove it first to update it.');
      throw error;
    }
    return name;
  }
  async list() {
    try { return (await fs.readdir(this.directory)).filter(name => /^[\w-]+\.js$/.test(name)).sort(); }
    catch (error) { if (error.code === 'ENOENT') return []; throw error; }
  }
  async remove(input) {
    const name = input.endsWith('.js') ? input : `${input}.js`;
    if (!/^[\w-]+\.js$/.test(name)) throw Error('Use an installed plugin name from .plugins.');
    try { await fs.unlink(path.join(this.directory, name)); }
    catch (error) { if (error.code === 'ENOENT') throw Error('External plugin not found.'); throw error; }
    return name;
  }
}
module.exports = { ExternalPlugins };
