'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { Store } = require('../lib/db/store');

test('group settings and warnings are persisted without lost concurrent writes', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'amni-store-'));
  try {
    const file = path.join(dir, 'settings.json');
    const store = await new Store(file).init();
    await Promise.all(Array.from({ length: 15 }, () => store.warn('group@g.us', 'user@s.whatsapp.net')));
    await store.setGroup('group@g.us', { antilink: 'warn', welcome: true });
    const reopened = await new Store(file).init();
    assert.equal(reopened.warnings('group@g.us', 'user@s.whatsapp.net'), 15);
    assert.equal(reopened.group('group@g.us').antilink, 'warn');
    assert.equal(reopened.group('group@g.us').welcome, true);
    assert.equal(reopened.group('new@g.us').antilink, 'off');
    await reopened.clearWarn('group@g.us', 'user@s.whatsapp.net');
    assert.equal(reopened.warnings('group@g.us', 'user@s.whatsapp.net'), 0);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
