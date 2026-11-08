'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const dotenv = require('dotenv');

function parseNumbers(input) {
  const parts = String(input || '').split(',').map(v => v.trim());
  if (!parts.length || parts.some(v => !/^\+?[\d ()-]+$/.test(v))) throw Error('Use phone numbers with country codes, separated by commas.');
  const numbers = parts.map(v => v.replace(/\D/g, ''));
  if (numbers.some(v => !/^[1-9]\d{6,14}$/.test(v))) throw Error('Each number must have 7-15 digits, including country code.');
  return [...new Set(numbers)];
}

function createOwnerUpdater(config, environment = process.env) {
  let queue = Promise.resolve();
  return numbers => {
    const work = queue.then(async () => {
      const file = path.join(config.root, '.env');
      let text;
      try { text = await fs.readFile(file, 'utf8'); }
      catch (error) {
        if (error.code !== 'ENOENT') throw error;
        try { text = await fs.readFile(path.join(config.root, 'config.env'), 'utf8'); }
        catch (legacyError) {
          if (legacyError.code !== 'ENOENT') throw legacyError;
          text = await fs.readFile(path.join(config.root, '.env.example'), 'utf8');
        }
      }
      const existing = String(dotenv.parse(text).OWNER_NUMBERS || '').split(',').map(v => v.replace(/\D/g, '')).filter(Boolean);
      const owners = [...new Set([...existing, ...config.owners, ...numbers])];
      const newline = text.includes('\r\n') ? '\r\n' : '\n';
      const pattern = /^\s*(?:export\s+)?OWNER_NUMBERS\s*=/;
      let written = false;
      const lines = text.split(/\r?\n/).filter(line => {
        if (!pattern.test(line)) return true;
        if (written) return false;
        written = true;
        return true;
      }).map(line => pattern.test(line) ? `OWNER_NUMBERS=${owners.join(',')}` : line);
      if (!written) {
        if (lines.at(-1) === '') lines.pop();
        lines.push(`OWNER_NUMBERS=${owners.join(',')}`, '');
      }
      const temporary = `${file}.${process.pid}.owners.tmp`;
      try {
        await fs.writeFile(temporary, lines.join(newline), { mode: 0o600 });
        await fs.rename(temporary, file);
      } finally { await fs.rm(temporary, { force: true }); }
      for (const number of owners) config.owners.add(number);
      environment.OWNER_NUMBERS = owners.join(',');
      return numbers;
    });
    queue = work.catch(() => {});
    return work;
  };
}
module.exports = { parseNumbers, createOwnerUpdater };
