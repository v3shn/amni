'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createVersionResolver } = require('../lib/wa-version');

test('current web version is bounded and cached across reconnects', async () => {
  let calls = 0;
  const resolve = createVersionResolver({ fetchLatestWaWebVersion: async options => {
    calls++;
    assert.equal(options.timeout, 10000);
    return { isLatest: true, version: [2, 3000, 123456] };
  } });
  const results = await Promise.all([resolve(), resolve()]);
  assert.deepEqual(results, [{ version: [2, 3000, 123456] }, { version: [2, 3000, 123456] }]);
  assert.equal(calls, 1);
});

test('failed, stale or malformed version lookups preserve bundled defaults', async () => {
  for (const response of [null, { isLatest: false, version: [2, 3000, 1] }, { isLatest: true, version: ['bad'] }]) {
    const warnings = [];
    const resolve = createVersionResolver({ fetchLatestWaWebVersion: async () => {
      if (!response) throw Error('offline');
      return response;
    } }, message => warnings.push(message));
    assert.deepEqual(await resolve(), {});
    assert.equal(warnings.length, 1);
  }
});
