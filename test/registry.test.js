'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { Registry } = require('../lib/registry');

test('register and dispatch regex command with optional argument', () => {
  const registry = new Registry();
  const command = registry.bot({ pattern: 'ping ?(.*)', type: 'misc' }, () => {});
  assert.equal(command.name, 'ping');
  assert.equal(registry.find('PING hello')?.match, 'hello');
  assert.equal(registry.find('ping')?.match, '');
  assert.equal(registry.find('pinger hello'), null);
});
test('reject duplicate command and invalid command name', () => {
  const registry = new Registry();
  registry.bot({ pattern: 'hello ?(.*)' }, () => {});
  assert.throws(() => registry.bot({ pattern: 'hello' }, () => {}), /Duplicate/);
  assert.throws(() => registry.bot({ pattern: '!bad' }, () => {}), /Invalid/);
});
