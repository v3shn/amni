'use strict';
const crypto = require('node:crypto');
function createWebhook(config) {
  if (!config.webhookUrl) return null;
  const url = new URL(config.webhookUrl);
  if (url.protocol !== 'https:') throw Error('WEBHOOK_URL must use HTTPS');
  return async ctx => {
    const body = JSON.stringify({
      event: 'message', session: ctx.session, id: ctx.id,
      from: ctx.jid, sender: ctx.sender, isGroup: ctx.isGroup,
      pushName: ctx.pushName, text: ctx.text,
      timestamp: Math.floor(Date.now() / 1000)
    });
    const signature = 'sha256=' + crypto.createHmac('sha256', config.webhookSecret || config.apiKey).update(body).digest('hex');
    const response = await fetch(url, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(7000), headers: { 'content-type': 'application/json', 'x-amni-signature': signature }, body });
    if (!response.ok) throw Error(`Webhook HTTP ${response.status}`);
  };
}
module.exports = { createWebhook };
