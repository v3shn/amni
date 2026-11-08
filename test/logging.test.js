'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const createLogger = require('../lib/logger');
const { quietSignalLogs } = require('../lib/signal-logs');

test('logs use short readable lines and omit raw objects and stacks', () => {
  const lines = [];
  const logger = createLogger('info', { write: line => lines.push(line) });
  logger.info({ name: 'main', credentials: { secret: 'private' } }, 'Connected');
  logger.error({ err: Error('Download failed') }, 'Command failed');
  logger.debug('Hidden debug');
  assert.equal(lines.length, 2);
  assert.equal(lines[0], '[AMNI] [main] Connected\n');
  assert.equal(lines[1], '[ERROR] Command failed: Download failed\n');
  assert.doesNotMatch(lines.join(''), /private| at |hostname|pid/);
});

test('signal log filter hides key dumps, limits warnings and preserves other errors', t => {
  const forwarded = [], warnings = [];
  t.mock.method(console, 'error', (...args) => forwarded.push(args));
  const restore = quietSignalLogs({ warn: message => warnings.push(message) });
  try {
    console.info('Closing session:', { secret: 'private' });
    console.warn('Session already closed', { secret: 'private' });
    console.error('Failed to decrypt message with any known session...');
    console.error('Session error:Bad MAC', 'private stack');
    console.error('Unrelated application error');
    assert.equal(warnings.length, 1);
    assert.deepEqual(forwarded, [['Unrelated application error']]);
  } finally { restore(); }
});
