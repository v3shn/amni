# Architecture

AMNI is a modular WhatsApp bot by v3shn. `index.js` loads configuration, the JSON settings store, plugins, sessions and the optional HTTP API.

- `lib/config.js`: configuration validation and downloader executable discovery.
- `lib/sessions.js`: independent authentication directories, connection lifecycle, queued credential saves, startup timestamp filtering and bounded duplicate suppression.
- `lib/context.js`, `lib/plugins.js`: message parsing, authorization and command dispatch.
- `lib/registry.js`: command registration and matching.
- `lib/db/store.js`: shared group settings and warning counters using serialized atomic JSON writes.
- `lib/downloader.js`: public source validation, optional provider fallback, bounded transfers and yt-dlp subprocess handling.
- `plugins/`: command implementations. Video result selections are stored in memory and matched to user, chat, session and quoted message ID.
- `qr.js`: standalone pairing, credential verification, logout recovery and explicit fresh reset.

One process is assumed per data directory. Each account has its own `data/auth/<name>` tree; settings and warnings are shared. Confirmed logout deletes that account's auth and resets shared settings. Reconnection does not replay messages predating startup.

The HTTP API is optional, authenticated and bound to localhost by default. Webhooks contain message text and metadata. Secrets and auth directories must stay outside version control.

The downloader validates media signatures and byte limits. Configured provider hosts are checked for private addresses before fetch; DNS is not pinned, so DNS rebinding remains a limitation. yt-dlp manages its own network access and temporary files. Use trusted providers and operating-system network restrictions where needed.

Unit tests use fake transports. Smoke tests use real dependencies with mocked WhatsApp sockets. Live pairing, WhatsApp delivery, group permissions, restricted media and container builds require separate environment-specific checks.
