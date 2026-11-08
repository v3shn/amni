# Security policy

AMNI is an unofficial WhatsApp Web client automation project. Protect WhatsApp linked-device credentials and your API key.

- Never commit `.env`, `config.env`, or `data/` (especially `data/auth/`). The `.gitignore` excludes these paths.
- Set a strong random `API_KEY` (32+ characters) if the API is enabled. Restrict port 3000 to loopback or an authenticated TLS reverse proxy.
- Set `PUBLIC_MODE=false` unless you explicitly want other users to invoke non-owner commands.
- Install only trusted plugins. A JavaScript plugin executes code in the bot process.
- Do not send bulk, unsolicited, deceptive or spam messages.
- Use an HTTPS webhook endpoint that you own and verify the `x-amni-signature` HMAC with a strong `WEBHOOK_SECRET`.
- Use system access controls and encrypted, access-restricted backups for `data/auth/`.
- When upgrading Baileys, review breaking changes and test login before production use.
- API rate limiting is best effort and in-memory, not a substitute for a firewall or a gateway.

If you suspect a session has leaked, unlink that device from WhatsApp's Linked Devices menu and rotate credentials. Do not share pairing codes or terminal QR screenshots.

## Downloader security

- Third-party provider endpoints are operator-configured. Do not use untrusted API keys or commit their configuration to a public repository.
- Public video links sent to third-party download APIs may be recorded by those services. Do not send private media links or cookies.
- The source link parser only accepts HTTPS YouTube/Instagram links; API media links must be HTTPS and cannot resolve to local/loopback/private addresses.
- The download size limit is configurable via `DOWNLOAD_MAX_MB`; default is 45 MiB. Limit applies to API transfers and yt-dlp-produced files.
- Automated downloads may violate platform rules or rights of content owners. Use for public content that you are permitted to download.
