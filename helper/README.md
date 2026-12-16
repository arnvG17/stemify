# Stemify local helper

Windows 10/11 x64: extract the complete ZIP into a folder you control, double-click **Setup.cmd** once, then **Start.cmd** whenever you want to import YouTube audio. Leave the helper terminal open. Setup downloads checksum-verified yt-dlp and FFmpeg; it also installs portable Node.js 22 if a suitable Node is unavailable. No administrator access, paid service, account, PATH changes or system service is needed.

In Stemify choose **Paste YouTube link → Connect helper**. On the helper page click **Connect to Stemify**. The pairing stays in this browser on this computer. You can then paste video links and import MP3s into any of the three tools. Run Setup again to update download tools if YouTube changes.

From the source project: `npm run helper:setup`, then `npm run helper`. The helper package itself needs no npm dependencies.

Only finished public YouTube videos up to ten minutes are supported. Links with a video ID plus playlist parameters import that one video. Standalone playlists, live/upcoming streams, missing durations and downloads over 300 MiB are rejected. No account cookies, credentials, DRM bypass or access-control bypass are supported. Use videos you have permission to download. YouTube may deny individual requests or change its extraction requirements.

The helper binds only `127.0.0.1:8765`. The browser must pair using its local connection page; API requests require the pairing key and an explicitly allowed application origin. Default origins are local development ports 5173 and 4173 plus the production site https://stemify.kriv.workers.dev. For another hosted Stemify instance, run `Start.cmd --origin https://your-site.example` (an exact origin, without a trailing slash). Allow local-network access if the browser asks. Do not expose or forward this port.

Audio is downloaded and converted in a dedicated temporary directory on this computer, then copied into the browser's single-song studio. The browser never uploads audio to the helper. Successful imports, cancellation, failures, expiry and normal shutdown clean temporary helper files. A force-killed helper can leave its own temporary directory in the OS temp folder; no user audio library is maintained. MP3 conversion is lossy and cannot improve source quality; the main tools export lossless 32-bit float WAV or 320 kbps MP3.

The pairing key is stored in `.tools/pairing-key`; browser pairing is an origin-local preference. Keep it private. Closing the terminal stops the helper; the three normal audio tools continue to work.

For macOS/Linux with Node.js 22+, install yt-dlp (including its EJS component), FFmpeg and ffprobe using their supported installation method, then pass absolute `AUDIO_LAB_YTDLP`, `AUDIO_LAB_FFPROBE` and `AUDIO_LAB_FFMPEG_DIR` environment paths when running `node server.mjs`. The automatic setup and platform qualification currently cover Windows x64.

Stemify helper source: AGPL-3.0-only, see LICENSE. Dependencies retain their upstream terms and are downloaded separately: [yt-dlp](https://github.com/yt-dlp/yt-dlp), [FFmpeg builds and notices](https://www.gyan.dev/ffmpeg/builds/), [Node.js](https://nodejs.org/en/about/previous-releases). The official standalone yt-dlp includes EJS; the helper enables Node as its JavaScript runtime. See [EJS setup](https://github.com/yt-dlp/yt-dlp/wiki/EJS).
