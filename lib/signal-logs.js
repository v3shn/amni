'use strict';

// libsignal prints session/key objects directly to console, bypassing Baileys' logger.
// Match only its known messages; preserve unrelated console output.
let installed = false;
function quietSignalLogs(logger) {
  if (installed) return () => {};
  installed = true;
  const originals = {};
  let lastWarning = -Infinity;
  const routine = ['Closing session:', 'Opening session:', 'Removing old closed session:',
    'Session already closed', 'Session already open', 'Migrating session to:',
    'Closing open session in favor of incoming prekey bundle', 'Decrypted message with closed session.'];
  for (const method of ['info', 'warn', 'error']) {
    originals[method] = console[method];
    console[method] = (...args) => {
      const first = args[0];
      if (typeof first === 'string') {
        if (routine.includes(first)) return;
        if (first === 'Failed to decrypt message with any known session...' || first.startsWith('Session error:')) {
          if (Date.now() - lastWarning >= 30000) {
            lastWarning = Date.now();
            logger.warn('Message decryption failed; waiting for retry. If persistent, re-pair the session.');
          }
          return;
        }
      }
      originals[method].apply(console, args);
    };
  }
  return () => {
    for (const method of Object.keys(originals)) console[method] = originals[method];
    installed = false;
  };
}
module.exports = { quietSignalLogs };
