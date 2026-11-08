'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');

// Single-process atomic JSON store. Auth keys are managed separately by Baileys.
class Store {
  constructor(file) { this.file = file; this.data = { groups: {}, warnings: {} }; this.queue = Promise.resolve(); }
  async init() {
    await fs.mkdir(path.dirname(this.file), { recursive: true, mode: 0o700 });
    try { this.data = { groups: {}, warnings: {}, ...JSON.parse(await fs.readFile(this.file, 'utf8')) }; }
    catch (err) { if (err.code !== 'ENOENT') throw err; }
    return this;
  }
  group(jid) { return { antilink: 'off', antispam: 'off', antiwords: { enabled: false, words: [] }, welcome: false, goodbye: false, ...this.data.groups[jid] }; }
  async setGroup(jid, update) {
    return this.modify(data => { data.groups[jid] = { ...this.group(jid), ...update }; return data.groups[jid]; });
  }
  warnings(jid, sender) { return this.data.warnings[`${jid}:${sender}`] || 0; }
  async warn(jid, sender) {
    return this.modify(data => {
      const key = `${jid}:${sender}`;
      data.warnings[key] = (data.warnings[key] || 0) + 1;
      return data.warnings[key];
    });
  }
  async clearWarn(jid, sender) { return this.modify(data => { delete data.warnings[`${jid}:${sender}`]; }); }
  reset() {
    const work = this.queue.then(async () => {
      this.data = { groups: {}, warnings: {} };
      await fs.rm(this.file, { force: true });
    });
    this.queue = work.catch(() => {});
    return work;
  }
  modify(fn) {
    const work = this.queue.then(async () => {
      const result = fn(this.data);
      const tmp = `${this.file}.${process.pid}.tmp`;
      await fs.writeFile(tmp, JSON.stringify(this.data, null, 2), { mode: 0o600 });
      await fs.rename(tmp, this.file);
      return result;
    });
    this.queue = work.catch(() => {});
    return work;
  }
}
module.exports = { Store };
