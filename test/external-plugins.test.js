'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { ExternalPlugins } = require('../lib/external-plugins');
const { Registry } = require('../lib/registry');
const { loadPlugins } = require('../lib/plugins');

test('external plugin install validates source, lists files and removes only external files', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'amni-plugin-'));
  const manager = new ExternalPlugins(root, async () => ({ body: Buffer.from('module.exports = ({bot}) => {};') }));
  const name = await manager.install('https://gist.githubusercontent.com/example/abcdef123456/raw/hello.js');
  assert.deepEqual(await manager.list(), [name]);
  await assert.rejects(manager.install('https://gist.githubusercontent.com/example/abcdef123456/raw/hello.js'), /already installed/);
  await assert.rejects(manager.remove('../index.js'), /installed plugin name/);
  await assert.rejects(manager.remove('missing'), /not found/);
  await manager.remove(name);
  assert.deepEqual(await manager.list(), []);
});
test('external plugin rejects HTML, syntax errors and unsafe URL forms without executing code', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'amni-plugin-invalid-'));
  const manager = new ExternalPlugins(root, async () => ({ body: Buffer.from('<html>not source</html>') }));
  await assert.rejects(manager.install('http://example.com/plugin.js'), /HTTPS/);
  await assert.rejects(manager.install('https://user:pass@example.com/plugin.js'), /HTTPS/);
  await assert.rejects(manager.install('https://raw.githubusercontent.com/user/repo/main/plugin.js'), /Only GitHub Gist/);
  await assert.rejects(manager.install('https://gist.githubusercontent.com/example/abcdef/raw/plugin.js'), /web page/);
  manager.fetchSource = async () => ({ body: Buffer.from('module.exports = (') });
  await assert.rejects(manager.install('https://gist.githubusercontent.com/example/abcdef/raw/plugin.js'), /invalid JavaScript/);
  assert.deepEqual(await manager.list(), []);
});

test('Gist page resolves its JavaScript file and rejects ambiguous or non-Gist targets', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'amni-gist-'));
  let files = { 'hello.js': { filename: 'hello.js', raw_url: 'https://gist.githubusercontent.com/user/abcdef/raw/123/hello.js' } };
  const manager = new ExternalPlugins(root, async url => ({ body: Buffer.from(url.startsWith('https://api.github.com/')
    ? JSON.stringify({ files }) : 'module.exports = () => {};') }));
  const name = await manager.install('https://gist.github.com/user/abcdef');
  assert.match(name, /^hello-/);
  files['second.js'] = { filename: 'second.js', raw_url: files['hello.js'].raw_url };
  await assert.rejects(manager.install('https://gist.github.com/user/abcdef'), /one JavaScript file/);
  delete files['second.js'];
  files['hello.js'].raw_url = 'https://example.com/plugin.js';
  await assert.rejects(manager.install('https://gist.github.com/user/abcdef'), /valid GitHub Gist/);
});

test('startup loads valid external plugins and rolls back failed registrations', async () => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'amni-plugin-load-'));
  await fs.mkdir(path.join(dataDir, 'plugins'));
  await fs.writeFile(path.join(dataDir, 'plugins', 'bad.js'), "module.exports=({bot})=>{bot({pattern:'partial'},()=>{});bot({pattern:'ping'},()=>{});};");
  await fs.writeFile(path.join(dataDir, 'plugins', 'good.js'), "module.exports=({bot})=>bot({pattern:'externalhello'},ctx=>ctx.reply('hello'));");
  const registry = new Registry(), warnings = [];
  loadPlugins(registry, { config: { dataDir, root: dataDir, prefix: '.', owners: new Set() }, store: {}, logger: { warn: message => warnings.push(message) } });
  assert.ok(registry.find('ping'));
  assert.ok(registry.find('externalhello'));
  assert.equal(registry.find('partial'), null);
  assert.equal(warnings.length, 1);
  for (const command of ['plugin', 'plugins', 'removeplugin']) assert.equal(registry.find(command).cmd.ownerOnly, true);
});
