# Stemify

**Split a song, shape the mix, and download it—all on your own device.**

[Open Stemify](https://stemify.kriv.workers.dev) · [Stem Splitter](https://stemify.kriv.workers.dev/#stems) · [Vocal Remover](https://stemify.kriv.workers.dev/#vocals) · [BPM & Key](https://stemify.kriv.workers.dev/#tempo)

Stemify is a React + TypeScript audio studio that runs its audio-processing pipeline in the browser. It separates four stems with HTDemucs and isolates vocals with Kim Vocal 2, lets you balance the resulting stems, and changes tempo and pitch independently.

The website serves the application and runtime files. **Your computer supplies the CPU, GPU, and memory that process your recording.** There is no hosted audio-processing API, account system, or paid inference service.

Using the live site only requires a compatible browser and device. YouTube links use the hosted import service; visitors do not install software or pair a helper.

**Jump to:** [Local setup](#1-run-it-locally) · [Browser/CPU/GPU architecture](#2-what-runs-where) · [GPU setup](#check-your-gpu-setup) · [Tempo previews](#4-bpm-tempo-and-pitch) · [Downloads](#5-playback-mixing-and-downloads) · [YouTube import](#7-youtube-import) · [Troubleshooting](#9-troubleshooting) · [Real pipeline checks](#10-verify-the-real-pipeline)

## What you can do

| Tool | Result |
| --- | --- |
| Stem Splitter | Vocals, Drums, Bass, and Other as separate, aligned stereo tracks |
| Vocal Remover | A vocal track and an instrumental track |
| BPM & Key | BPM/key estimates, manual correction, independent tempo and pitch changes |
| Stem mixer | Per-stem volume, mute, exclusive solo, synchronized playback, and final mix export |
| Downloads | Individual original-level stems or the current mix, as WAV or MP3 |

The home page contains an **illustrative** stem preview. It is a visual example, not a preloaded separated recording. Upload your own song to get real waveforms, playback, and downloads.

### Use it in four steps

1. Choose a tool and select one recording, or paste a public YouTube link and import its audio.
2. Press **Create stems** or **Remove vocals**. For BPM & Key, wait for analysis and choose your target settings.
3. Play the result. Adjust stem volumes, mute, and solo—or listen to the latest tempo/pitch preview.
4. Choose **WAV** or **MP3**, then download an individual stem or your final mix.

Keep the tab open while processing. No audio is saved as a persistent project when the tab closes.

---

## 1. Run it locally

### What you need

- **Node.js and npm.** Node.js 22.23+ is recommended for the complete workflow, including the deployment CLI. Local development has also been tested with Node.js 22.19.
- **A current desktop Chrome or Edge browser** for the tested workflow.
- **A working WebGPU adapter** for faster separation, or CPU/WebAssembly for short clips when GPU processing is unavailable. The model still needs substantial memory on either engine.
- Internet access for dependency installation and the first model download.

Normal use does **not** require Python, PyTorch, CUDA, a model-training environment, or a local inference server. The browser talks to your GPU through WebGPU and the graphics driver already installed on your system.

### Install and start

From the project directory:

```sh
npm ci
npm run dev
```

Open [http://127.0.0.1:5173](http://127.0.0.1:5173).

Installation runs a postinstall script that prepares the pinned ONNX/Essentia/Signalsmith runtime assets and packages the optional YouTube helper. It does not download the separation model.

Routes:

| URL fragment | Page |
| --- | --- |
| `#home` or no fragment | Hero page |
| `#stems` | Stem Splitter |
| `#vocals` | Vocal Remover |
| `#tempo` | BPM & Key |

### Optional: prepare the model for development

```sh
node scripts/download-model.mjs stems
node scripts/download-model.mjs vocals
```

These commands download and verify each pinned model into the ignored `experiments/models` directory. The development server serves only explicitly whitelisted model files locally. This is useful when testing with fresh browser profiles.

Production builds do not include that directory or the model weights.

### Check the production build locally

```sh
npm run build
npm run preview
```

Open [http://127.0.0.1:4173](http://127.0.0.1:4173). Stop the development/preview server with **Ctrl+C**.

Use the provided HTTP servers rather than opening `index.html` through `file://`: modules, runtime fetches, and browser security settings need the intended serving environment.

## 2. What runs where?

“Browser processing” does not mean every operation runs on the GPU.

| Work | Location | Technology |
| --- | --- | --- |
| Interface and session state | Browser main thread | React, TypeScript |
| Metadata and audio decoding/resampling | Browser | music-metadata, Web Audio |
| BPM and musical-key estimation | Processing Web Worker, CPU | Essentia WASM |
| FFT/spectrogram preparation and reconstruction | Processing Web Worker, CPU | JavaScript signal-processing helpers |
| Neural stem-separation inference | Your GPU or CPU, coordinated by the processing worker | ONNX Runtime Web + WebGPU/WASM |
| Tempo and pitch transformation | Processing Web Worker, CPU | Signalsmith Stretch WASM |
| Synchronized listening | Browser audio engine | Web Audio sources and gain nodes |
| Final mix and WAV/MP3 encoding | Export Web Worker, CPU/WASM | Float32 WAV writer, LAME through wasm-media-encoders |
| Website and runtime delivery | Cloudflare | Workers Static Assets |
| YouTube retrieval | Hosted Samplecut API, reached through the existing Worker | Public no-key API |

A **browser Web Worker** is a background thread in the visitor’s browser. A **Cloudflare Worker** is the hosting service. They are different: Cloudflare does not execute the separation model or receive your selected recording.

```mermaid
flowchart TD
    A["Choose one local audio file"] --> B["Browser metadata and decode"]
    B --> C{"Selected tool"}
    C -->|Stems / vocals| D["CPU: normalize, segment, prepare spectrogram"]
    D --> E["Your GPU or CPU: selected model through ONNX Runtime Web"]
    E --> F["CPU: reconstruct and overlap-add aligned stems"]
    C -->|BPM / key| G["CPU/WASM: analyse an excerpt"]
    G --> H["CPU/WASM: render tempo/pitch preview"]
    F --> I["Web Audio: listen and adjust the mix"]
    H --> I
    I --> J["Download: render full tempo track when needed"]
    J --> K["Export worker: mix and encode WAV or MP3"]
    K --> L["Save an audio file to your device"]
```

Workers keep expensive JavaScript and DSP away from the interface thread. They do not make the work free: processing speed and memory use still depend on the visitor’s hardware.

## 3. How GPU separation actually works

### First use

When you press **Create stems** or **Remove vocals**, the app:

1. Reads and decodes the selected recording locally to 44.1 kHz stereo PCM.
2. Checks GPU features, approximate reported device memory and logical CPU cores. Automatic mode selects GPU or CPU and conservative recording limits before decoding audio or downloading the model.
3. Loads the pinned model from browser storage, a development-only local model URL, or its public upstream URL.
4. Checks the model’s byte count and SHA-256 before using it.
5. Loads the ONNX runtime and creates a session using the selected GPU or CPU execution provider.
6. Processes overlapping segments and reconstructs the full-length outputs.

The first run includes model download, runtime initialization, and GPU setup. It can take noticeably longer than later runs. A cached model avoids downloading the weights again, but the inference session may still need to initialize.

### Current model and processing profile

Each tool uses the same full-resolution model on phones and desktops.

| Setting | Stem Splitter | Vocal Remover |
| --- | --- | --- |
| Model | HTDemucs | Kim Vocal 2 (MDX-Net) |
| Source | `timcsy/demucs-web-onnx` | `aaatmy/uvr-mdx-net-onnx` |
| Pinned revision | `92e33df61cfc9eb820272aaa62d2ef6dcf4d950d` | `1d1cf7c799e578a6ba1167c6ecbb010fe4c92649` |
| File | `htdemucs_embedded.onnx` | `Kim_Vocal_2.onnx` |
| Download size | 180,534,758 bytes (172 MiB) | 66,759,214 bytes (64 MiB) |
| Processing rate | 44,100 Hz, stereo | 44,100 Hz, stereo |
| Segment length | 343,980 samples (7.8 seconds) | 122,368 core samples (2.77 seconds) |
| Segment overlap | 25% | 25% |
| Precision | Float32 | Float32 |
| Profile ID | `htdemucs-webgpu-25-v1` | `kim-vocal2-44k-128-v1` |

The vocal model uses a 128-frame spectrogram window on both device types. After verifying the original model, the loader adjusts its two declared time dimensions; weights and graph operations remain intact. This reduces working memory compared with the original 256-frame window. Phones never switch to a lower-rate vocal model. CPU vocal separation uses a dedicated WASM worker with up to two threads when browser isolation and hardware allow it; WebGPU uses the same weights and window.

The exact hash and manifest live in [the model registry](src/models/registry.ts). Model provenance and dependency terms are recorded in [third-party notices](THIRD_PARTY_NOTICES.md).

### From one mixture to aligned stems

For four-stem separation, the CPU first applies reversible global normalization. Each fixed-size segment produces waveform and spectrogram inputs for the model. ONNX Runtime dispatches the neural graph to the local GPU.

The worker reads the model outputs, reconstructs the frequency-domain contribution, and combines overlapping segments with weighted overlap-add. Finally, it reverses normalization and builds waveform peaks for display. Input/output tensors are disposed after use.

The stems retain their shared timeline and stereo alignment. They are not individually peak-normalized, so their relative levels remain useful for mixing.

**Vocal Remover uses Kim Vocal 2.** It prepares a stereo spectrogram, predicts the vocal spectrum, and reconstructs overlapping windows. It then computes:

```text
instrumental = original decoded mixture − aligned estimated vocals
```

This does not guarantee perfect isolation. Bleed and artifacts depend on the recording and the model.

### Is there a CPU fallback?

**Automatic mode prefers a suitable WebGPU adapter and can use CPU/WASM.** The desktop device panel shows the chosen engine and recording limit. Phones select the engine automatically and hide processor settings. A GPU initialization or inference error may trigger one CPU retry in a fresh worker. Download, integrity and invalid-audio errors do not trigger that retry. Explicit GPU mode reports its failure without switching engines.

Both engines use the same pinned full-precision model, 44.1 kHz stereo and 25% overlap. All eligible devices accept recordings up to **10 minutes and 300 MiB**, with a 1 GiB result-PCM limit. Phones, unknown memory reports, fewer than four logical cores, or a memory report below 8 GiB use **Careful mode** with reduced memory retention; they no longer receive separate 30/60-second or 64 MiB result caps. A memory report of 2 GiB or less blocks the four-stem model; the smaller vocal model allows reported 2 GiB devices and blocks reports of 1 GiB or less. These checks are not measurements of free memory or a guarantee that a long recording fits a particular phone.

Careful mode disables the CPU allocation arena and memory-pattern retention. Spectrum reconstruction uses views of one stem at a time instead of copying all four. The separation worker is terminated before playback buffers are created, releasing its WASM heap and GPU resources.

If a tab reloads during separation, a session-storage marker selects **Recovery mode**, with reduced memory retention and the same ten-minute input limit. This detects an incomplete run; it does not establish that memory caused it, restore the recording or resume completed segments. Phones can still terminate a tab while the model is active. Keep it visible and download completed results. Increasing processing time does not fix insufficient memory.

BPM detection, key detection, tempo/pitch changes, playback, and export do not require GPU separation.

### Check your GPU setup

Use desktop Chrome or Edge with graphics acceleration enabled, and keep the browser and system graphics drivers current. A dedicated NVIDIA GPU is not mandatory; integrated Intel Iris Xe has been used in this project’s recorded checks. That is evidence for the tested device, not a guarantee for every integrated GPU.

In the browser’s developer console:

```js
const adapter = await navigator.gpu?.requestAdapter();

console.table({
  secureContext: window.isSecureContext,
  crossOriginIsolated: window.crossOriginIsolated,
  webgpuAvailable: Boolean(navigator.gpu),
  adapterAvailable: Boolean(adapter),
});
```

A secure context and an available adapter are needed for the GPU path. WebGPU is a browser capability; an installed graphics card alone does not prove the browser can use it. See [MDN’s WebGPU documentation](https://developer.mozilla.org/en-US/docs/Web/API/WebGPU_API) and [ONNX Runtime’s WebGPU guide](https://onnxruntime.ai/docs/tutorials/web/ep-webgpu.html).

The app also expects its isolation headers for the configured runtime. WebGPU’s general secure-context requirement and this app’s cross-origin isolation configuration are separate concerns.

## 4. BPM, tempo, and pitch

BPM & Key decodes and retains the source at its original sample rate. For analysis, it makes a separate representative excerpt of up to 90 seconds and resamples that excerpt to 44.1 kHz for Essentia.

Detection is an estimate. You can correct the source BPM, root note, and major/minor label manually. Changing a key label alone does not transpose audio.

When valid tempo or pitch settings change:

1. Outdated playback stops and its listening approval is cleared.
2. After 400 ms without another change, the worker transforms the first 60 seconds of source audio—or the whole source if shorter.
3. You press Play to hear the new preview.
4. Starting that latest preview unlocks **Download full track**.
5. Download renders the entire source with the same settings and encodes the selected format.

The preview is limited by **source** duration: slowing 60 seconds to 0.5× produces roughly 120 seconds of preview output.

Signalsmith Stretch changes tempo and pitch independently. The supported speed range is 0.5×–2×, and pitch is −12 to +12 semitones.

```text
speed ratio = target BPM / source BPM
output duration ≈ source duration / speed ratio
```

For example, 100 → 125 BPM is 1.25× speed, so a 60-second source becomes about 48 seconds while preserving pitch when the semitone shift is zero.

## 5. Playback, mixing, and downloads

All stems use one Web Audio clock. Play, pause, and seek move them together; separate HTML audio elements are not used as independent stem clocks.

- Stem volume ranges from **0–150%**.
- Mute excludes a stem; exclusive solo auditions one stem.
- Stem Splitter initially plays the full mix.
- Vocal Remover initially plays the instrumental with vocals muted.
- The bottom **listening volume starts at 70%** and changes playback loudness only.

**Individual stem downloads keep the original stem level**, regardless of the mixer sliders, mute, or solo.

**Download mix includes the current stem volumes, mute, and solo.** Listening volume is not baked into that file.

| Format | Export behavior |
| --- | --- |
| WAV | 32-bit IEEE Float PCM at the processing sample rate; retains headroom and stereo alignment |
| MP3 | LAME encoding at 320 kbps, 44.1 kHz; lossy, with possible encoder padding |

For MP3, the export worker first measures the combined PCM peak. If it exceeds full scale, the whole output receives one attenuation factor before encoding. It does not independently normalize stems and alter their balance.

Mixing and encoding use bounded chunks. The app does not allocate another complete mixed PCM recording just to combine stems. WAVs over the 512 MiB buffered-download threshold use the browser’s save-file picker; a browser without that picker reports an error and suggests MP3.

Audio downloads are individual files. There is no batch queue, folder export, or audio ZIP export.

## 6. Files, memory, caching, and privacy

### Input and memory limits

- One active recording and one processed result.
- Mono or stereo input, up to **10 minutes** and **300 MiB**.
- Source sample rates from 8–192 kHz; decoding support depends on the browser and container/codec.
- WAV, MP3, and FLAC are the main input targets.
- Separation outputs at 44.1 kHz. Tempo processing retains the source rate.
- Processed result PCM is limited to **1 GiB**.

The result cap is **not** a cap on total browser memory. Decoded source buffers, playback copies, tensors, model data, runtime heaps, and GPU allocations use additional memory. A ten-minute stereo 44.1 kHz Float32 stem alone is about 202 MiB; four are about 808 MiB before those other allocations.

Start with a short clip when checking a device. Faster GPU hardware does not eliminate browser memory limits.

### What is stored?

| Data | Lifetime / storage |
| --- | --- |
| Selected file, decoded PCM, stems, and mixer settings | Current browser session |
| Model weights | Origin-private file storage (OPFS), or Cache API fallback |
| Website/runtime assets | Normal browser HTTP caching |
| YouTube request | Current page; cancelled on leaving the tool |
| YouTube temporary download | Managed by Samplecut; its anonymous download links expire after about an hour |

Caching the weights does not make this a guaranteed offline app: application/runtime assets must also be available, and there is no service-worker offline installation.

Model caching is best effort: private browsing, quota restrictions, browser cleanup, or eviction can cause another download. If persistent storage fails, a verified model can still be used in memory for that visit.

**Clear audio** and **Clear model cache** do different jobs. Clearing audio removes the current session’s recording/result references; clearing the cache removes reusable model files. Immediate physical-memory erasure is not guaranteed by JavaScript.

Cancelling terminates active browser-worker work. Session generations and settings revisions prevent late messages from replacing newer audio. Closing the tab stops browser processing. Samplecut may finish or cache a retrieval after the browser disconnects; its service controls that storage. There is no persistent audio library in Stemify.

### What crosses the network?

Ordinary file processing fetches application assets, runtime files, and model weights. The selected recording is not sent to Cloudflare or the model host. The model host receives the model-file request, not your song.

YouTube import sends the selected public link through the site's Worker to Samplecut. The provider retrieves and converts that video, and the Worker streams its MP3 to the browser. Local-file uploads and processed stems are never sent to the provider.

## 7. YouTube import

The fourth and fifth studio tabs are **YT → MP3** (`#yt-mp3`) and **YT → MP4** (`#yt-mp4`). Both also have home-page shortcuts. These sections save the source without loading an audio tool or a separation model; Save again reuses the retrieved file. Leaving the section cancels its pending request.

Every Download MP3 button previews the video thumbnail and embeds that same JPEG in the downloaded track as ID3v2.3 front-cover artwork. Cover writing uses the video title from the download filename and does not parse existing track metadata or re-encode the audio. Thumbnail requests use the site's same-origin proxy to YouTube's image CDN. Format parsers needed for processing and MP4 validation are bundled together and loaded at startup, avoiding missing lazy parser files after deployment.

MP3 uses the existing Samplecut route described below. MP4 looks up the public link through [Prexzy APIs](https://docs.prexzyapis.com/) directly from the browser, with credentials omitted. It passes the selected progressive MP4 address to `POST /api/youtube/video`, which streams the H.264 video and AAC audio together through the site. Only complete video-with-audio formats are accepted. The Worker restricts media requests to HTTPS YouTube CDN addresses, validates redirects and bounds streaming to 300 MiB. Before saving, the browser verifies that both tracks and a duration up to ten minutes are present. The source is saved without re-encoding. Provider failures remain retryable through the form.

Paste a public video link and choose **Load Link** on the hero or **Import audio** in a tool. No helper installation, pairing, API key or YouTube developer account is required.

Choose **Download MP3** to save the retrieved YouTube audio without starting processing. The form reuses that retrieved file if you subsequently import the same link. Once a song is loaded, **Download original audio** saves the source file unchanged, including after processing; it does not call the provider again.

```text
YouTube link → existing Worker → Samplecut audio API → MP3 → browser audio tools
```

The Worker calls [Samplecut's documented public API](https://samplecut.app/developers), which handles retrieval and conversion. It streams the MP3 through the site's own origin because the provider restricts browser CORS. No Docker, Containers, downloader processes or separate backend are deployed.

The app accepts finished public videos up to ten minutes and audio up to 300 MiB. It validates the provider's duration before streaming and enforces the size limit while transferring. The browser also checks the recording before processing. Source retrieval can take a few minutes. Cancelling aborts the site's request and ignores late results; the provider may retain its own cached audio according to its service policy.

Samplecut's anonymous allowance is **10 calls per 10 minutes per IP**, with best-effort availability and no SLA. Calls from the Worker use its outbound IP, so multiple visitors may share the allowance. Explicit retryable errors are retried at most twice when Retry-After is five seconds or less; longer waits and non-retryable errors are shown immediately. No paid API key is configured. See the [provider limits](https://samplecut.app/guides/free-audio-api#limits).

Only the selected public link goes to Samplecut. Local-file uploads, processed stems and mixer settings stay in the browser. The interface identifies the provider before import. MP3 conversion cannot improve source quality.

### Develop and deploy

```sh
npm run dev
npm run build
npx cf deploy --prebuilt --dry-run
npm run deploy
```

The Cloudflare Vite plugin runs the API in the Workers runtime locally and builds the Worker plus browser assets into `.cloudflare/output/v1`. Deployment uses the existing Cloudflare account and Worker; authentication with `npx cf auth login` is needed when not already connected. Publishing only static assets omits the API. The old standalone helper remains as source tooling and is no longer used by the website.

## 8. Hosting and browser security

The application uses **Cloudflare Workers Static Assets** and a Worker route to Samplecut's audio API. Deployment output is `.cloudflare/output/v1`. Stem separation, BPM, tempo, pitch and export processing run in the browser.

Required response headers are defined in [public/_headers](public/_headers):

```http
Cross-Origin-Opener-Policy: same-origin
Cross-Origin-Embedder-Policy: require-corp
```

The CSP permits same-origin code/assets/API and the listed model-delivery hosts. It allows WebAssembly compilation with `wasm-unsafe-eval` without enabling general JavaScript `unsafe-eval`.

The ONNX WASM binary is delivered as two static parts, reassembled in the browser, and checked against its original SHA-256. This preserves the runtime bytes while avoiding the project’s earlier hosting/compression issue. Do not add a Brotli Content-Encoding override to these ordinary `.wasm` parts.

The runtime is still used alongside the WebGPU provider. A WASM filename containing “threaded” does not mean every operation is CPU-parallel: the current inference runtime configuration sets its WASM thread count to one.

### Deploy your own instance

The repository uses the `cf` CLI and [cloudflare.config.ts](cloudflare.config.ts). Change its account ID and Worker name to your own before deploying another instance.

```sh
npm run build:deploy
npx cf deploy --prebuilt --dry-run
npx cf auth login
npx cf deploy --prebuilt
```

Use a Node release supported by the pinned CLI and run `npm run build:deploy` first. Only the generated Worker and web assets are published; development model files, recordings, credentials and diagnostic results stay out of the deployment. If using a different host, configure equivalent isolation/CSP headers there.

See [deployment notes](docs/DEPLOYMENT.md) for the existing site and validation history.

## 9. Troubleshooting

| Symptom | Check |
| --- | --- |
| “WebGPU is unavailable” | Use a current tested desktop browser, enable graphics acceleration, update graphics drivers, and check the adapter diagnostic above |
| First separation seems slow | The first run downloads about 172 MiB of weights and initializes the runtime/GPU graph; inspect the progress message |
| Model verification fails | Clear the model cache and retry a complete download; do not bypass the checksum |
| WASM loading or isolation error | Use the Vite server or correctly configured HTTPS host; check response headers and browser Network/Console panels |
| Unknown BPM / no tempo preview | Enter the original BPM manually, then choose a valid 0.5×–2× target ratio |
| Download is disabled in BPM & Key | Start playback of the latest preview after changing settings |
| Audio file will not decode | Try WAV or MP3; check duration, size, channel count, and browser codec support |
| Memory limit / GPU allocation failure | Try a shorter clip and close other heavy tabs; the result budget does not include every allocation |
| Large WAV cannot download | Use desktop Chrome/Edge with save-file picker support, or choose MP3 |
| YouTube import cannot connect | Check the provider response and `/api/youtube/import` routing; static-only deployment does not include the API |
| Model downloads again | Browser storage may have been cleared/evicted, or a different origin/profile is in use |

## 10. Verify the real pipeline

Fast checks:

```sh
npm test
npx tsc --noEmit
npm run test:browser
npm run build
```

Browser tests cover real decoding, tempo/pitch DSP, playback, WAV/MP3 encoding, downloads, navigation, and helper fixtures. **Fast separation UI tests substitute deterministic model outputs**; they are not proof that a real GPU/model run succeeded.

To test actual GPU separation, prepare the model and start `npm run dev`, then use a second terminal:

```sh
node scripts/download-model.mjs stems
node scripts/download-model.mjs vocals
node scripts/smoke-studio.mjs
```

That script runs the real model for both separation tools using generated audio, validates individual/mixed WAVs, exercises playback, and checks mobile layout. Results are written to ignored `experiments/results`.

For a production-build tempo/MP3 smoke check, start `npm run preview` and run this in another PowerShell terminal:

```powershell
$env:AUDIO_LAB_BASE_URL = 'http://127.0.0.1:4173/'
node scripts/smoke.mjs
```

Use the default development URL by omitting that environment variable. Python/native ONNX experiments are optional numerical comparison tools, not prerequisites for using the browser application.

See [benchmarks](docs/BENCHMARKS.md) for observed hardware and historical results. Numerical agreement with a reference measures implementation consistency; it is not a music-separation quality score or a speed guarantee for other devices.

## Code map

| Area | Responsibility |
| --- | --- |
| `src/ui`, `src/components/ui` | Hero/studio screens, upload controls, demos, and player UI |
| `src/queue/engine.ts` | Single-song session, buffer ownership, revisions, cancellation; the folder name is historical |
| `src/core` | Shared types, input validation, decoding, and tool settings |
| `src/models` | Pinned model manifest, verified downloads, and cache |
| `src/inference` | ONNX runtime, segmentation, normalization, and stem reconstruction |
| `src/analysis`, `src/dsp` | Essentia analysis and Signalsmith tempo/pitch processing |
| `src/playback` | Shared audio clock and gain graph |
| `src/export`, `src/workers` | Worker commands, chunked mixing, WAV writing, and MP3 encoding |
| `helper` | Shared download jobs and URL validation; older standalone-helper source |
| `server` | Worker route for the hosted Samplecut audio API |
| `scripts`, `experiments` | Runtime preparation, deployment checks, and numerical diagnostics |

The interface uses locally bundled fonts, Phosphor icons, native touch scrolling, desktop Lenis scrolling, and CSS upload-card animation. Demo illustrations are separate from actual audio results.

## License and project status

Application source: **AGPL-3.0-only**. Dependencies and model assets retain their own terms; see [LICENSE](LICENSE) and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

This is a working browser studio with real local GPU/DSP processing. Wider device qualification and music listening remain ongoing work. Unsupported extras—persistent audio projects, mixer presets, batch processing, FLAC output, and alternative separation models—are not included in the current app.


### Phone performance

Touch devices use native scrolling; desktop smooth scrolling also stops when the page is hidden. The landing reveal uses coalesced scroll updates and the selected-file animation uses CSS, so the Motion library is no longer included in browser bundles. Data Saver and 2G connections require a tap before loading the walkthrough video.

Playback waveforms share one cached SVG path per track instead of recreating hundreds of bars on every position update. Position polling runs only during visible playback. Phone mute, solo and download buttons have 44-pixel targets; URL fields use the URL keyboard and 16-pixel text.

Downloads use browser-managed Blob buffering and at most ten progress updates per second during a transfer, plus a final completion update. Changing the link releases the previous cached file. MP3 cover writing remains independent of audio metadata parsing, and the ten-minute/300 MiB input limits remain unchanged.

Run `node scripts/measure-phone.mjs <label>` against a production preview (port 5190 by default), or set `AUDIO_LAB_BASE_URL` for a deployed site. It records JavaScript bytes and synthetic Chromium Pixel 7 measurements with 4x CPU slowdown in ignored `experiments/results/phone-*.json`. These are browser-emulation measurements, not physical-phone benchmarks. `tests/browser/phone.spec.ts` checks touch layouts, Data Saver, real PCM playback, paused polling, truncated downloads and embedded covers.

### Phone vocal quality checks

The new vocal model was compared with known isolated sources from eight 6.8-second stereo reference mixtures at 44.1 kHz. It improved vocal SDR on all eight versus both the former phone Open-Unmix model and the desktop HTDemucs vocal output. The median new vocal SDR was 9.32 dB. These short reference clips are useful regression evidence, not a promise of perfect separation on every recording.

Run `node scripts/benchmark-phone-separation.mjs phone <audio-file>` and the corresponding `desktop` command against a development server on port 5200, or set `AUDIO_LAB_BASE_URL`. The script performs real inference, saves both WAV downloads, and records the model, sample count, engine and network activity under ignored `experiments/results/vocal-quality`. Without an audio argument it runs the locally prepared reference mixtures. Android browser emulation verifies the phone code path; it does not measure a physical phone's speed, memory or thermal behavior.
