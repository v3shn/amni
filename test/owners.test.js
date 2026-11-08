'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { parseNumbers, createOwnerUpdater } = require('../lib/owners');
const { Registry } = require('../lib/registry');

test('sudo validates and normalizes comma-separated phone numbers', () => {
  assert.deepEqual(parseNumbers('+91 91111 11111,919222222222,919222222222'), ['919111111111', '919222222222']);
  for (const input of ['', '123', '919111111111,', 'abc919111111111', '1234567\nAPI_KEY=x', '1234567@lid']) {
    assert.throws(() => parseNumbers(input));
  }
});
test('sudo additions serialize, preserve env settings and existing owners, and persist', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'amni-owners-'));
  const file = path.join(root, '.env');
  await fs.writeFile(file, '# settings\r\nAPI_KEY=keep-private\r\nOWNER_NUMBERS=919111111111\r\nPUBLIC_MODE=false\r\n');
  const config = { root, owners: new Set(['919000000000']) }, env = {};
  const add = createOwnerUpdater(config, env);
  await Promise.all([add(['919222222222']), add(['919333333333'])]);
  const text = await fs.readFile(file, 'utf8');
  assert.match(text, /API_KEY=keep-private\r\n/);
  assert.match(text, /PUBLIC_MODE=false/);
  assert.equal(text.match(/OWNER_NUMBERS=/g).length, 1);
  for (const number of ['919111111111', '919000000000', '919222222222', '919333333333']) {
    assert.ok(config.owners.has(number));
    assert.ok(env.OWNER_NUMBERS.includes(number));
    assert.ok(text.includes(number));
  }
});
test('quoted setsudo grants access immediately and rejects LIDs and nonowners', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'amni-sudo-command-'));
  await fs.writeFile(path.join(root, '.env'), 'OWNER_NUMBERS=919111111111\n');
  const registry = new Registry(), config = { root, prefix: '.', owners: new Set(['919111111111']) };
  require('../plugins/05_owner')({ bot: registry.bot.bind(registry), config, store: {} });
  const command = registry.find('setsudo').cmd;
  assert.equal(command.ownerOnly, true);
  const replies = [];
  const ctx = { isOwner: false, reply_message: { jid: '919222222222@s.whatsapp.net' }, reply: async text => replies.push(text) };
  await command.handler(ctx, '');
  assert.equal(config.owners.has('919222222222'), false);
  ctx.isOwner = true;
  await command.handler(ctx, '');
  assert.equal(config.owners.has('919222222222'), true);
  assert.match(replies.at(-1), /No restart needed/);
  ctx.reply_message.jid = '55555555555@lid';
  await command.handler(ctx, '');
  assert.equal(config.owners.has('55555555555'), false);
  assert.match(replies.at(-1), /no phone number/);
});
test('failed env writes do not grant owner access', async () => {
  const config = { root: path.join(os.tmpdir(), 'amni-missing-parent', 'missing'), owners: new Set() };
  await assert.rejects(createOwnerUpdater(config, {})(['919222222222']));
  assert.equal(config.owners.size, 0);
});
