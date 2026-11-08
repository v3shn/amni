'use strict';

// Memory only: never persist chat content or download private media to disk.
class DeletedMessages {
  constructor({ enabled = false, maxEntries = 1000, ttlMs = 3600000, now = Date.now } = {}) {
    this.enabled = enabled;
    this.maxEntries = maxEntries;
    this.ttlMs = ttlMs;
    this.now = now;
    this.messages = new Map();
  }
  key(key) { return JSON.stringify([key?.remoteJid, key?.id]); }
  prune() {
    for (const [id, item] of this.messages) {
      if (this.now() - item.savedAt >= this.ttlMs) this.messages.delete(id);
    }
    while (this.messages.size > this.maxEntries) this.messages.delete(this.messages.keys().next().value);
  }
  remember(message) {
    if (!this.enabled || !message?.key?.id || !message.key.remoteJid || message.key.fromMe || !message.message) return;
    if (message.key.remoteJid === 'status@broadcast' || message.key.remoteJid.endsWith('@newsletter')) return;
    const content = message.message;
    // Do not retain disappearing or view-once content, or protocol/control events.
    if (message.messageStubType || content.protocolMessage || content.ephemeralMessage ||
        content.viewOnceMessage || content.viewOnceMessageV2 || content.viewOnceMessageV2Extension ||
        Object.values(content).some(v => v?.contextInfo?.expiration)) return;
    this.prune();
    const id = this.key(message.key);
    if (!this.messages.has(id)) this.messages.set(id, { message: structuredClone(message), savedAt: this.now() });
    this.prune();
  }
  async recover(sock, key, logger) {
    if (!this.enabled) return;
    this.prune();
    const id = this.key(key);
    const cached = this.messages.get(id);
    if (!cached || !sock.user?.id) return;
    // Remove synchronously before sending to prevent duplicate deletion alerts.
    this.messages.delete(id);
    const ownJid = sock.user.id.replace(/:\d+(?=@)/, '');
    const original = cached.message;
    const sender = original.key.participant || original.key.remoteJid;
    try {
      await sock.sendMessage(ownJid, { text: `🗑️ Deleted message\nFrom: ${sender}\nChat: ${original.key.remoteJid}` });
      await sock.sendMessage(ownJid, { forward: original });
    } catch {
      logger.warn('Deleted message could not be forwarded; the original media may no longer be available.');
    }
  }
  clear() { this.messages.clear(); }
}
module.exports = { DeletedMessages };
