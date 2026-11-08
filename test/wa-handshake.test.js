'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('QR configuration keeps full history and advertises a web browser handshake', async () => {
  const baileys = require('@whiskeysockets/baileys');
  const { generateRegistrationNode } = await import('@whiskeysockets/baileys/lib/Utils/validate-connection.js');
  const source = fs.readFileSync(path.join(__dirname, '../qr.js'), 'utf8');
  const identity = source.match(/browser:\s*Browsers\.(\w+)\('([^']+)'\)/);
  assert.ok(identity);
  assert.match(source, /syncFullHistory:\s*true/);
  const config = { ...baileys.DEFAULT_CONNECTION_CONFIG,
    browser: baileys.Browsers[identity[1]](identity[2]), syncFullHistory: true };
  const payload = generateRegistrationNode(baileys.initAuthCreds(), config);
  assert.equal(payload.webInfo.webSubPlatform, baileys.proto.ClientPayload.WebInfo.WebSubPlatform.WEB_BROWSER);
  const props = baileys.proto.DeviceProps.decode(payload.devicePairingData.deviceProps);
  assert.equal(props.requireFullSync, true);
  assert.equal(props.platformType, baileys.proto.DeviceProps.PlatformType.CHROME);
});
