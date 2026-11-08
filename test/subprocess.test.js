'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { runProgram } = require('../lib/downloader');

test('subprocess output remains complete above the old metadata limit', async () => {
  const result = await runProgram(process.execPath, ['-e', "process.stdout.write('x'.repeat(300000))"]);
  assert.equal(result.length, 300000);
});
test('subprocess rejects oversized output rather than truncating JSON', async () => {
  await assert.rejects(runProgram(process.execPath, ['-e', "process.stdout.write('x'.repeat(3*1024*1024))"]), /too much metadata/);
});
test('subprocess timeout reports a useful error', async () => {
  await assert.rejects(runProgram(process.execPath, ['-e', 'setInterval(()=>{},1000)'], { timeout: 100 }), /timed out/);
});
test('missing downloader reports setup guidance', async () => {
  await assert.rejects(runProgram('amni-nonexistent-executable', []), /YT_DLP_BINARY/);
});
