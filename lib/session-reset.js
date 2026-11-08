'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const { validateName } = require('./session-setup');

async function resetSession(dataDir, name, store, authRoot = path.join(dataDir, 'auth')) {
  validateName(name);
  const root = path.resolve(dataDir);
  const directory = path.resolve(authRoot, name);
  if (path.relative(root, directory).startsWith('..')) throw Error('Invalid session path');
  await fs.rm(directory, { recursive: true, force: true });
  // Settings and warnings are shared by all sessions.
  if (store?.reset) await store.reset();
  else await fs.rm(path.join(root, 'settings.json'), { force: true });
}
module.exports = { resetSession };
