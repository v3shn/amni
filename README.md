# AMNI

A modular WhatsApp bot by **v3shn**, using Baileys. Includes QR pairing, multiple sessions, group moderation, media tools, YouTube search/downloads, Instagram downloads and an optional text-message API.

## Setup

Install Node.js 22+, Git, and npm. For downloads, also install current yt-dlp and FFmpeg and make them available on PATH. They are separate programs; npm does not install them.

```sh
npm ci
```

Copy `.env.example` to `.env` and set `OWNER_NUMBERS` to your number with country code. The default prefix is `.`. Private mode accepts commands from configured owners and the linked account. Set `PUBLIC_MODE=true` to allow other users to run ordinary commands.

```sh
node qr.js --start
```

Scan the terminal QR using WhatsApp > Linked devices > Link a device. After initial sync, the bot starts. For later restarts:

```sh
node index.js
```

In Windows PowerShell, use `npm.cmd start` instead of `npm start` if execution policy blocks npm.ps1. Stop with Ctrl+C. Run only one process per session; stop the bot before running qr.js against the same session.

## Sessions and recovery

```sh
node qr.js second
node qr.js main --reset --start
```

`--reset` deletes the named session's authentication files and the shared settings/warnings database before pairing. Confirmed logout also clears that session and shared settings. Other sessions' authentication files remain. Temporary network failures preserve credentials. Saved credentials are checked with WhatsApp before reuse.

Only new messages sent since startup are processed. Offline queued commands and history messages are skipped, and duplicate message IDs are filtered during reconnects. Send a fresh command after starting the bot.

Credentials are in `data/auth/<session>`. Group settings and warnings are shared in `data/settings.json`. Use persistent storage for deployments.

## Commands

Existing owners can add full owners through WhatsApp with `.setsudo 919111111111,919222222222`, or quote a user's message and send `.setsudo`. This appends the numbers to `OWNER_NUMBERS` in `.env`, preserves existing owners, and activates access immediately without a restart. When a quoted sender only has a hidden WhatsApp ID, enter their phone number explicitly. Added sudo users have full owner permissions, including permission to add more owners.

Deleted-message forwarding is enabled by default (`ANTI_DELETE=true`). Incoming messages received since startup are cached in memory for up to one hour (maximum 1,000 per session). When WhatsApp reports a deletion, AMNI sends an alert and forwards the cached original to the linked account's own chat. Set `ANTI_DELETE=false` to disable it and restart. The cache clears on restart/logout; messages the bot never received, its own sent messages, status updates, view-once and disappearing messages are excluded. Media forwarding may fail if the original file is no longer available. This is not a permanent message archive.

| Command | Purpose |
| --- | --- |
| `.menu`, `.help ping` | Commands and help |
| `.ping` | Send a status message, then edit it with latency |
| `.alive`, `.uptime`, `.system`, `.settings` | Status and diagnostics |
| `.video Radhima`, `.ytv Radhima` | Top five YouTube results; quote the list and reply `2` to download the second result |
| `.video <YouTube URL>`, `.ytv <URL>` | Download a YouTube video, up to 720p |
| `.song <title or YouTube URL>`, `.yta <YouTube URL>` | Download audio as MP3 |
| `.yts <query>` | Search YouTube |
| `.insta <Instagram URL>`, `.instagram <URL>` | Download a public Reel or post |
| `.sticker`, `.toimage` | Convert a quoted image or sticker |
| `.groupinfo`, `.tagall`, `.kick`, `.promote`, `.demote` | Group tools |
| `.mute`, `.unmute`, `.invite` | Group configuration |
| `.antilink`, `.antispam`, `.antiwords`, `.warn`, `.resetwarn` | Moderation |
| `.welcome on`, `.goodbye on` | Group greetings |
| `.owner`, `.echo`, `.jid`, `.whoami`, `.say` | Other tools |
| `.setsudo <numbers>` or quoted `.setsudo` | Add full owners and save them to .env |

Video result selections are restricted to the requesting user, chat and session, expire after 10 minutes, and are cleared by a restart. Quote the actual result message when selecting a number.

## Downloader configuration

Set `YT_DLP_BINARY` to an executable path if yt-dlp is not on PATH. AMNI also detects `.cache/tools/yt-dlp.exe` on Windows or `.cache/tools/yt-dlp` on Linux/macOS. This local cache is excluded from Git and is not included in the source ZIP. Each new deployment must install its runtime tools.

FFmpeg is required for MP3 conversion and merging separate video/audio streams. Some content requires login, is restricted, or is unavailable; these cases cannot be guaranteed to download. Keep yt-dlp updated when platform behavior changes.

Optional download APIs can be configured using `download-providers.example.json`: copy it into `data/download-providers.json`, replace placeholder endpoints, and set `DOWNLOADER_PROVIDERS_FILE=data/download-providers.json`. Put API keys in `.env`. Providers run in order, with local yt-dlp as the fallback. No external download API is configured by default.

## Optional HTTP API

Set `API_MODE=true`, `API_KEY` to a random secret of at least 16 characters, and keep `API_HOST=127.0.0.1` unless intentionally configuring remote access. `API_MODE=only` disables WhatsApp commands.

- `GET /health`: health status, no authentication.
- `GET /api/sessions`: session status.
- `POST /api/send`: JSON `{ "to": "countrycodenumber", "text": "Hello", "session": "main" }`.

All `/api` routes require the `x-api-key` header. The API supports text only and has a per-process request limit. Use TLS and access restrictions for remote access.

Optional `WEBHOOK_URL` receives message text and metadata over HTTPS. `WEBHOOK_SECRET` (or API_KEY) signs the raw request body with HMAC SHA-256 in `x-amni-signature`. Only configure a trusted destination.

## Validation

```sh
npm test
npm run check
npm run smoke
```

Tests cover command routing, authorization, QR persistence, session cleanup, replay filtering, settings, download validation and subprocess failures. The smoke check starts the application with real dependencies and mocked WhatsApp sockets; it checks API authentication and image conversion. Automated tests do not prove live WhatsApp delivery or availability of external media services.

## External plugins through WhatsApp

Owners can install a trusted compatible plugin using `.plugin https://gist.github.com/USER/GIST_ID`, list saved external plugins with `.plugins`, and remove one with `.removeplugin <name shown in the list>`. Restart after installing or removing. Installed files are stored privately under `data/plugins`; they are excluded from the source ZIP. Removing a file does not unload commands until restart.

Only GitHub Gist links are accepted. A Gist page must contain exactly one .js file; for multiple files, use the specific gist.githubusercontent.com raw file link. Page links are resolved through the GitHub Gists API (https://docs.github.com/en/rest/gists/gists#get-a-gist). Downloads are size/time limited, checked for JavaScript syntax, and cannot overwrite built-in plugins. Syntax checks do not establish trust: external JavaScript runs with full access to credentials and files. Only install code you trust. Plugins must export a synchronous registration function, for example:

```js
module.exports = ({ bot }) => {
  bot({ pattern: 'hello ?(.*)', desc: 'Say hello', type: 'general' },
    async ctx => ctx.reply('Hello!'));
};
```

Plugins written for other bots may need adaptation. Failed registration is skipped with a startup warning; arbitrary external code cannot be sandboxed by these checks.

## GitHub upload

Upload source files, `package.json`, `package-lock.json`, `.env.example`, documentation and `.github/workflows/ci.yml`. Never upload `.env`, `config.env`, `data/`, `node_modules/`, `.cache/`, logs or private backups. `.gitignore` covers these local files; it cannot remove secrets already committed to Git history.

Use `npm ci` on a fresh clone, configure `.env`, install yt-dlp/FFmpeg, and pair a new session. CI runs the tests and offline checks on Node 22. Docker includes Git, FFmpeg and the distribution's yt-dlp package; platform changes may require a newer yt-dlp. Build with `docker build -t amni .`, then provide `.env` and persistent `/app/data` storage at runtime.

## License

MIT. Copyright 2026 v3shn. WhatsApp connectivity uses the community-maintained [Baileys](https://github.com/WhiskeySockets/Baileys) library. AMNI is independent and is not affiliated with WhatsApp. Respect copyright, privacy and platform rules.
