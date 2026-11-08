'use strict';
const { numberOf, toJid, mentionTargets } = require('./utils');
const { isAdmin } = require('./moderation');
let activeRegistry;
function bindRegistry(registry) { activeRegistry = registry; }
function bot(options, handler) {
  if (!activeRegistry) throw Error('AMNI command registry is not initialised');
  return activeRegistry.bot(options, handler);
}
const sleep = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));
module.exports = {
  bot, bindRegistry,
  isAdmin, sleep,
  jidToNum: numberOf, toJid, mentionTargets
};
