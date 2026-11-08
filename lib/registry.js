'use strict';
class Registry {
  constructor() { this.commands = new Map(); }
  bot(options, handler) {
    if (!options || typeof options.pattern !== 'string' || typeof handler !== 'function') throw TypeError('bot({ pattern }, handler) required');
    const name = options.pattern.trim().split(/[\s?(]/)[0].toLowerCase();
    if (!/^[\w-]+$/.test(name)) throw Error(`Invalid command: ${name}`);
    if (this.commands.has(name)) throw Error(`Duplicate command: ${name}`);
    const regex = new RegExp(`^${options.pattern}$`, 'i');
    const cmd = { name, regex, desc: options.desc || '', type: options.type || 'misc', ownerOnly: !!options.ownerOnly, onlyGroup: !!options.onlyGroup, adminOnly: !!options.adminOnly, hide: !!options.hide, handler };
    this.commands.set(name, cmd);
    return cmd;
  }
  find(input) {
    const name = input.trim().split(/\s+/)[0].toLowerCase();
    const cmd = this.commands.get(name);
    if (!cmd) return null;
    const match = cmd.regex.exec(input.trim());
    return match ? { cmd, match: (match[1] || '').trim() } : null;
  }
  list() { return [...this.commands.values()].filter(cmd => !cmd.hide).sort((a, b) => a.name.localeCompare(b.name)); }
}
module.exports = { Registry };
