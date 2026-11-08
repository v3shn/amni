'use strict';

// Resolve once per process so reconnects use the same protocol version.
function createVersionResolver(baileys, warn = () => {}) {
  let pending;
  return () => {
    if (!pending) pending = (async () => {
      try {
        const result = await baileys.fetchLatestWaWebVersion({ timeout: 10000 });
        if (result.isLatest && Array.isArray(result.version) && result.version.length === 3 &&
            result.version.every(value => Number.isSafeInteger(value) && value >= 0)) {
          return { version: result.version };
        }
      } catch {}
      warn('Could not resolve current WhatsApp Web version; using Baileys bundled version.');
      return {};
    })();
    return pending;
  };
}

module.exports = { createVersionResolver };
