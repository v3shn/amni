# Release review

The source release excludes `.env`, session credentials, settings, downloaded tools, logs and installed dependencies. Preserve these local files privately; they are not needed in a GitHub source upload.

Validation: run `npm test`, `npm run check` and `npm run smoke`. The smoke test initializes real dependencies with mocked WhatsApp sockets and checks API health/authentication, offline-send rejection and Sharp image conversion. It does not connect to WhatsApp.

Live YouTube search has returned five results using the project-local Windows yt-dlp executable. That executable is ignored and is not part of the source release. New deployments must install yt-dlp and FFmpeg. Individual downloads and delivery depend on external services and must be tested with permitted public content.

Remaining verification: fresh-machine npm installation, Docker build, QR pairing and message delivery, group admin actions, Instagram downloads, audio conversion and video merging on the target deployment. A passing automated suite cannot guarantee availability of WhatsApp or media services.

No Git executable was available during this review, so tracked-file state and existing Git history could not be audited. Use the source-only release archive or inspect `git status` and `git ls-files` before committing. If a secret was previously published, rotate it and remove it from history.
