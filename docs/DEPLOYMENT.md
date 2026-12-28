# Stemify deployment

Live: https://stemify.arnv.in and https://stemify.kriv.workers.dev

Cloudflare Workers Static Assets, worker `stemify`, updated 2026-12-20.
Current Worker version: `d4b87074-9599-4866-842f-1dac49259432`.
Current Pages deployment: `1a2fc147-7625-4e24-a82d-07f17e3c76f3`.

## Phone vocal quality and simpler controls - published

Phones select processing automatically and hide the processor panel, routine memory/GPU copy, sample-rate labels and the original-level explanation. The new waveform loader shows the current stage, actual progress, elapsed time, a remaining-time estimate after the first section and Cancel. Reduced motion is respected and the timer pauses its updates while the page is hidden.

Vocal Remover uses the same full-resolution Kim Vocal 2 model, Float32 processing, 128-frame window and 25% overlap on phone and desktop. Four-stem separation retains HTDemucs. CPU vocals use a dedicated smaller WASM runtime with up to two threads, or one on devices reporting at most 2 GiB. No server processing or visitor-installed helper was added.

The new model improved all eight isolated-source reference comparisons against both the previous phone and desktop vocal output. Actual browser downloads reached 9.321 dB median vocal SDR, versus 7.708 dB for the previous desktop output. A real 90-second music conversion exported both complete 44.1 kHz stereo tracks on Android CPU/WASM and desktop WebGPU paths, with 117.06 dB vocal and 112.28 dB instrumental numerical agreement. These are browser-emulation and desktop-hardware checks, not physical-phone qualification or a guarantee of perfect isolation. See [quality evidence](PHONE_VOCAL_QUALITY.md).

TypeScript, the production build, deployment previews and all 116 unit checks passed. Development browser checks passed 41 scenarios. All 38 applicable production browser checks passed (four development-source diagnostics run separately). These cover the built loader, metadata parser bundling, cover art, MP4 validation and the merged first-principles explainer. Development-only diagnostics import TypeScript source and run against the development server; export protection and cancellation both passed there after being invoked once in the wrong environment. Actual six-second four-stem and vocal smoke checks passed playback, individual WAV and mixed WAV export. The latest committed explainer update was preserved during integration.

Both public hostnames serve main-kxGqbKJ_.js with COOP/COEP isolation. Fresh Android CPU/WASM conversions downloaded the pinned model, completed three inference sections and exported both complete 299,880-sample stereo WAVs on both sites. Their audio matches the desktop reference at more than 117 dB numerical SNR, with no page errors, audio uploads or horizontal page overflow. The new phone loader and output were visually checked. Raw reports and images stay in ignored experiments/results/vocal-quality/live-*.

## Phone performance — published

Replaced the two Motion uses with CSS and coalesced scroll updates, preserving the landing reveal and reduced-motion behavior. In Chromium Pixel 7 measurements, startup JavaScript on home, MP3 and tempo fell from 873,790 to 725,801 decoded bytes (16.9%). The before and final reports used the deployed site, with an additional production-preview measurement. Timing varied between runs and is not treated as a controlled speed comparison.

Touch scrolling is native. Playback uses compact cached SVG paths, updates position at 100 ms only while playing and visible, and retains normal seeking, mute, solo and export behavior. Phone controls use 44-pixel targets and URL keyboards. Data Saver/2G connections wait for an explicit walkthrough play action. Pages now assigns MP4 assets the video/mp4 content type. Downloads use browser-managed Blob buffering, throttled progress and release their old cache on a changed link. MP3 cover writing and ten-minute limits are preserved. The reading-audio stage is now emitted during separation preflight.

Validation: production build and both deployment previews passed, together with 109 unit/service checks and 36 production browser checks. The two browser checks that import development source directly were also run against the development server. A report-directory collision affected one test cleanup; the affected check passed when rerun sequentially with separate output directories. Source-separation UI checks use deterministic inference fixtures while decoding, playback, mixing and exports use real audio. Physical-phone testing is not claimed.

Both live sites return the current startup JavaScript and correctly typed walkthrough video. The public 19-second MP4 test downloaded with both media tracks on both sites. Real MP3 downloads through both entry points on both sites contained the matching JPEG cover and imported into the tempo tool without parser requests or errors. The provider initially returned a temporary busy response; the retry succeeded after its requested interval. The phone layout and thumbnail were visually inspected with no page errors or horizontal page overflow. Reports remain in ignored experiments/results/phone-*.json, phone-live.png and mp4-*.json.

## Phone MP3 metadata and cover fix — published

Removed audio metadata parsing from cover writing. Every Download MP3 entry point now embeds the video thumbnail, including the home and tool import forms. Processing and MP4 parsers are bundled as a startup dependency rather than fetched as separate lazy format modules. Both live sites serve the new startup files successfully.

The production build, deployment dry runs, 108 unit/runtime checks and 15 focused production browser checks passed. Live Chrome with Pixel 7 settings downloaded the public 19-second test video through both MP3 entry points on both sites. All four files contained the matching 15,921-byte JPEG front cover; importing the cached audio succeeded without another provider call or any parser-module request. Physical-phone testing remains with the user. Reproduce with `node scripts/validate-mp3-live.mjs`; reports are in ignored `experiments/results/mp3-*.json`.

## MP4 with audio — published

MP4 lookup now uses Prexzy's public browser API without credentials. The browser passes the selected progressive H.264/AAC address to the existing Worker, which validates the HTTPS YouTube CDN host, format and every redirect and streams at most 300 MiB. The browser verifies both tracks and the ten-minute duration before saving; no re-encoding or installed helper is needed.

On stemify.arnv.in and the Pages alias, MP4 transfers call the kriv backend directly. CORS is allowed only for those two exact origins and only on the MP4 endpoint; other cross-site API calls stay blocked. The Pages proxy continues handling audio and thumbnail requests. CSP permits only the additional public lookup API and the existing kriv backend.

The build, 108 unit/runtime checks and 17 browser checks passed; the downloader subset passed again after the final routing change. Live Chrome checks at 390 px downloaded the full 25,333,815-byte Big Buck Bunny MP4 through both hostnames. Native inspection found H.264 video and AAC audio, with a 596.474-second duration, and full decoding completed without errors. A 629,172-byte, 18.947-second public example also downloaded and decoded successfully on kriv. No page errors were reported. These are desktop Chrome checks at a phone viewport; physical-phone playback remains for the user's check.

Reports are in ignored experiments/results/mp4-*.json. Media samples remain local and ignored. MP4 changes were built in the isolated codex/mp4-downloads checkout to preserve concurrent mobile-processing work.

## YouTube downloader sections and MP3 artwork

The fourth and fifth studio tabs are YT → MP3 and YT → MP4. Home-page shortcuts open the same routes. All Download MP3 buttons display the video thumbnail and embed it as ID3v2.3 front-cover art without parsing track metadata or changing the encoded audio. The title comes from the download filename. Repeated downloads reuse the tagged file. Format parsers for processing and MP4 validation are bundled as one startup dependency, avoiding lazy parser requests after deployment. MP4 now uses Prexzy’s progressive video-with-audio endpoint, with browser validation of the video track, audio channels and ten-minute duration limit.

`npm run deploy` now publishes both destinations. The custom `stemify.arnv.in` hostname uses the existing `stemify-audio` Pages project because its zone is managed outside this Cloudflare account. Pages publishes the same browser assets plus a small reviewed API proxy to the kriv Worker. No DNS migration is needed. The kriv Worker keeps its existing Assets and Rate Limit bindings.

The thumbnail endpoint accepts only an eleven-character video identifier, fetches a fixed YouTube JPEG address and bounds the transfer at 2 MiB. Cover-art writing uses browser-id3-writer 6.4.0; its MIT notice is published with the app.

The production build, both deployment dry runs, 99 unit/runtime tests and 20 focused browser checks passed. The MP3 browser check reads the embedded JPEG and compares decoded PCM against the original audio sample for sample. Live Chrome checks at 390 px succeeded on both hostnames: the public example downloaded as a 782,398-byte MP3 with a matching 15,921-byte front-cover JPEG, title metadata and a 19.032-second duration. Both pages showed the thumbnail, with no page errors. Reports: `experiments/results/downloaders-stemify.arnv.in.json` and `experiments/results/downloaders-stemify.kriv.workers.dev.json`.

## Phone ten-minute limit and original-audio downloader — published

Removed the mobile 60-second and CPU 30-second recording caps, the recovery 15-second cap and the 64 MiB Careful result cap. Eligible phones now accept the same ten-minute, 300 MiB recordings and 1 GiB results as desktops while retaining reduced-memory engine settings. Actual device memory and GPU/model requirements still apply.

The YouTube form now offers Download MP3 without processing. Downloading and then importing the same link reuses the fetched File, and Download original audio remains available in the studio. The provider integration and processing-worker asset are unchanged.

The full build, 84 unit/runtime tests and 12 focused browser checks passed. The duration-boundary tests accept 599.9 and 600 seconds without trimming. Download tests compare exact MP3 bytes and verify that importing/downloading the same retrieved source makes only one provider request.

Real processing with emulated phone signals also completed a 90-second recording: 16 WebGPU segments, all 3,969,000 stereo samples retained, and a 31,752,058-byte vocal WAV exported with finite checked samples. There were no page errors. The pinned model, Float32 processing, 25% overlap and `htdemucs-webgpu-25-v1` profile are unchanged. This ran in desktop Chrome with phone policy/layout signals, not on a physical phone. Report: `experiments/results/long-mobile.json`.

After deployment, all three phone-policy checks passed on the live site. The final live MP3 retrieval check was blocked by Samplecut reporting that YouTube was temporarily refusing its requests. This upstream availability issue is separate from the removed mobile 60-second restriction. Exact MP3 saving and source reuse passed the browser fixtures; a successful fresh live download was not observed in this update.

## Phone device triage — published

Automatic GPU/CPU triage, conservative phone limits, reduced inference-memory retention and recovery mode are now live. Open https://stemify.kriv.workers.dev/#stems and test with a short local audio file. The earlier phone-only release used `deploy/static/cloudflare.config.ts`; the current root deployment preserves these features and includes the YouTube API. The live page returns HTTP 200 with the required COOP/COEP/CSP headers. See [device triage](DEVICE_TRIAGE.md) for device limits and validation details.

Post-deployment checks passed for all three device-policy browser scenarios and real GPU separation/playback/download of a 30-second synthetic fixture at 390 px. The first-use run took 140 seconds including the public model download and matched the existing reference outputs. No audio uploads or page errors were observed. Physical-phone memory limits remain unverified.

## Hosted YouTube API update — published

The importer now calls Samplecut's documented, anonymous audio API through the existing Worker at `POST /api/youtube/import`. The provider handles retrieval and MP3 conversion; the Worker validates the URL, duration and byte limits and streams the result to the browser. All Cloudflare Containers, Durable Object and Docker configuration has been removed. Visitors need no installation, pairing or API key. Stem separation, BPM, tempo, pitch and exports stay on-device.

Provider documentation and contract: https://samplecut.app/developers and https://api.samplecut.app/v1/openapi.json. Its free allowance is 10 calls per 10 minutes per IP, shared by callers using the same outbound Worker IP. Availability is best effort. Provider retryability and Retry-After are respected; short waits can retry at most twice, while long waits and non-retryable errors are surfaced. No paid API key is configured.

A direct live API test returned a 762,285-byte MP3 for the public 19-second example video `jNQXAC9IVRw`. The same video imported and decoded through the production preview and the published site with no page errors. All 81 unit/runtime checks, seven YouTube browser checks and three live phone/device-policy checks passed. The full build and deployment dry run passed. The deployed Worker has only Assets and Rate Limit bindings; no Container resources were provisioned.

The browser checks cover MP3 decoding and transformed exports, the hero form, cancellation and tool-switch handling, invalid/unavailable links, an older static deployment's HTML response and provider rate limits. Runtime checks verify normalized provider requests, streaming, duration/body bounds, private caller-header filtering and capped retry behavior. Public provider availability and shared anonymous limits remain external dependencies.

Build with `npm run build`, check with `cf deploy --prebuilt --dry-run`, and publish with `npm run deploy` (or deploy the verified output using `cf deploy --prebuilt`). Only assets deployments, including `deploy/static`, omit the API and cannot support YouTube import. Local development and production previews run the API through the Cloudflare Vite plugin; there is no separate development server to start.

## Hero reference update

Matched the supplied hero reference with minimal landing navigation, a compact file/link input panel, a wide green/purple/yellow/red stem illustration and three feature columns. The studio retains the animated upload card. Vocal preview visually isolates the vocal lane; the inline YouTube form exposes the existing local-helper connection workflow. The production build, 16 browser checks and Cloudflare dry run passed. The processing worker and model are unchanged.

## Studio redesign update

Published the hero page, interactive tool demos, Geist Sans/Mono typography, Phosphor icons, inertial scrolling and the animated upload card. The studio processes one song at a time, with individual stem downloads and a WAV/MP3 final mix. Tempo/pitch changes generate an excerpt preview; full-track transformation starts on Download.

The production build and Cloudflare dry run passed. Live Chrome checks passed for the hero, all three demo routes, 390px mobile layouts, isolated worker execution and a real transformed MP3 download. COOP/COEP and CSP are present, with no browser errors in those checks. Live WebGPU separation also passed for both tools using six seconds of generated stereo audio: playback, all six individual stem WAVs, final mixed WAVs and mobile layouts were validated. The model was fetched through the production public CDN and verified by its pinned checksum.

## Earlier qualification evidence

The processing-profile and numerical measurements below were recorded for version `bf1abbbb-19d5-4107-9ce8-f1432d46527e`. The current processing-worker asset and pinned model profile remain unchanged.

## Behavior

Both separation tools keep the approved `htdemucs-webgpu-25-v1` profile: the same pinned HTDemucs weights, full precision, WebGPU and 25% overlap. BPM and tempo algorithms are unchanged. Audio remains in the browser. The optional downloadable local helper accepts the exact production origin.

Cloudflare double-encoded the original precompressed GPU runtime despite its Content-Encoding header; Chrome received Brotli bytes instead of WebAssembly. The runtime is now packaged as two ordinary static files, reassembled and checked against the original binary before inference. Its SHA-256 is `ca319e9539cd0f1e291cf56074760121eaf39650f5dbf84b6e52c07f4b2944ec`; all 28,747,738 bytes are identical. Each file stays below the platform asset limit. No inference code, neural weights or audio enhancement settings changed for this fix.

## Validation

- Production build and Cloudflare dry run passed.
- 51 unit/helper checks and 12 browser checks passed.
- Live Chrome run on Intel Iris Xe completed all four stems from a 30-second generated stereo fixture, using the public model CDN and deployed runtime.
- Outputs agree with the existing native reference at 88.2–96.4 dB numerical SNR; these values exactly match the previous local WebGPU benchmark. This measures numerical consistency, not separation quality.
- Live Vocal Remover exported vocals byte-identical to Stem Splitter, plus a finite, aligned instrumental.
- Live BPM analysis and tempo rendering produced the expected 282,240 stereo samples at 44.1 kHz for the test clip.
- Desktop and 390px mobile checks passed; no page errors or non-GET audio transmissions were observed.
- COOP, COEP, CSP and runtime content decoding were checked on the live site.
- Credentials, recordings, model weights, diagnostic results and the optional application-source archive are absent from the deployed directory; private diagnostic paths return 404.

Detailed local proof: `experiments/results/stemify-deployment.json` (ignored by Git).

## Update

Use Node.js 22.23 or newer. Authenticate with `npx cf auth login`, then `npm run deploy`. Configuration is in `cloudflare.config.ts`. Only `dist` is deployed. Runtime assets are generated by the package postinstall script; after changing ONNX Runtime, review its pinned checksum and rerun `node scripts/prepare-runtime.mjs`.

## Resource transparency update

How it works now lists 21 verified upstream GitHub projects, their roles, the pinned Hugging Face model source and verification details. The help dialog explains the GPU/CPU processing flow and local file handling. Header and footer entry points are available on desktop and mobile, with a prominent jump button to the resource list. The production build and 12 existing browser checks passed. The processing-worker asset is unchanged from the audio-validated deployment above.

## YouTube audio fallback

The current mobile route starts with the site's own import endpoint. It tries available compatible streams and prefers audio-only formats. If the primary service is temporarily down, the Worker can request a full MP3 from [Samplecut](https://samplecut.app/developers) with the normalized public link. Samplecut now requires the `SAMPLECUT_API_KEY` Worker secret. Both sites use the same Worker. Keep the value out of Vite variables, configuration files and build output. If a phone cannot decode a returned video container, it can request an MP3 instead. Local separation never sends the uploaded recording to Samplecut.

A network or service outage can trigger one browser lookup as a final fallback. A browser retry skips the Worker backup to avoid duplicate Samplecut requests. Rate limits, refusals and size or duration errors stop processing. If a browser blocks automatic saving, the user can save the completed MP3 again without retrieving it a second time.
