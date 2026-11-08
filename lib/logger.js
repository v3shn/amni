'use strict';
const pino = require('pino');
module.exports = (level = 'info', output = process.stdout) => pino({
  level,
  redact: ['*.auth', '*.apiKey', '*.session', '*.credentials', 'req.headers.authorization', 'req.headers.x-api-key']
}, {
  write(line) {
    const entry = JSON.parse(line);
    const label = entry.level >= 50 ? 'ERROR' : entry.level >= 40 ? 'WARN' : 'AMNI';
    const session = entry.name ? ` [${entry.name}]` : '';
    const detail = entry.err?.message || (typeof entry.err === 'string' ? entry.err : '') || entry.reason;
    const clean = value => String(value).replace(/[\r\n\x00-\x1f]/g, ' ').slice(0, 220);
    output.write(`[${label}]${session} ${clean(entry.msg || '')}${detail ? `: ${clean(detail)}` : ''}\n`);
  }
});
