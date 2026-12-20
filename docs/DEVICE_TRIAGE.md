# Device triage

Processing remains on the visitor's device. Cloudflare serves website/runtime files; the audio file is not sent for inference. This feature does not add a cloud processing service.

`src/core/device.ts` combines a WebGPU adapter probe and buffer limits, approximate `navigator.deviceMemory`, logical CPU cores and phone/tablet signals. It does not allocate a large test model, probe memory until failure, measure actual free RAM, or use disk quota as a RAM estimate. Missing memory information selects the conservative policy.

| Mode | Selection | Maximum separation recording |
| --- | --- | --- |
| Standard | Desktop, suitable GPU, memory report at least 8 GiB, at least four logical cores | 10 minutes; 300 MiB source |
| Careful GPU | Phone/tablet, missing/lower memory report or fewer cores, with suitable GPU | 10 minutes; 300 MiB source |
| Careful CPU | No suitable GPU, or explicit CPU selection | 10 minutes; 300 MiB source |
| Recovery | An incomplete run from this tab or a caught memory-allocation failure | 10 minutes; 300 MiB source; reduced memory retention |
| Limited | Memory report at most 2 GiB, or an explicitly requested GPU is unavailable | Separation stops before decoding/model download |

The earlier 30/60-second Careful limits, 15-second Recovery limit and 64 MiB Careful result cap were removed at the user's request. All eligible modes now share the global ten-minute, 300 MiB source and 1 GiB result limits. Device signals choose the engine and reduced-memory settings. They are **not measured device qualification or promises that the model fits**. The pinned model still has fixed 7.8-second inputs; shortening a recording reduces source/result/playback memory, not the model's minimum working memory. Supporting a smaller model or segment graph would require a separately verified model export.

The processing selector offers Automatic, GPU and CPU. Both separation tools keep the pinned HTDemucs model, Float32 processing, 44.1 kHz stereo, normalization and 25% overlap. Actual engine/profile metadata describes the engine used. Selecting an engine does not bypass the safety limits. The tempo tool retains its existing processing behavior.

Careful mode disables ONNX CPU memory-arena and memory-pattern retention. Reconstruction reads views of a single stem's frequency tensor rather than allocating copies for all four. The main thread terminates a completed separation worker before creating playback buffers, releasing the runtime heap and GPU resource ownership. Other exceptions dispose input tensors as well. Automatic mode retries a reported GPU-provider error once in a fresh worker on CPU, redecoding the original transferred source with reduced memory retention and the same ten-minute limit. Ordinary download/integrity/audio errors and memory-pressure errors are not retried as GPU failures.

Duration and file limits are checked before full audio decoding or model download. Oversized recordings are rejected with an explanation; they are never silently trimmed. Four-stem output can still use more memory than a vocal pair, even though both run the same model.

Recovery uses a small session-storage marker. An incomplete run could mean a manual reload, an OS/browser termination, or another interruption. It does not prove an out-of-memory cause, restore the source file, or resume separated segments. Browser/OS tab termination cannot be reliably caught in JavaScript. Users must keep the tab visible, reselect their recording after reload and download results before closing the session.

## Ten-minute phone limit and source downloads

The mobile 60-second, CPU 30-second and recovery 15-second policy restrictions were removed. Eligible phones and desktops now use the same 10-minute/300 MiB source and 1 GiB result limits. Low-memory engine settings, explicit GPU availability checks, the known 2 GiB-model-memory refusal and genuine allocation-error handling remain in place. Browser/OS memory can still limit an actual recording; increasing the accepted duration does not increase physical RAM.

The YouTube form offers Download MP3 independently of importing into a tool. It caches the fetched File in that form so a subsequent import reuses the same bytes. Download original audio remains available once the source is loaded and saves that File without model inference or another provider request.

Validation: the build, all 84 unit/runtime checks and 12 focused browser checks passed. Tests cover the 599.9/600-second import boundary, longer-recording admission on GPU and CPU with reduced memory retention, no trimming, MP3 byte-for-byte downloads and reuse, cancellation, provider errors, phone width, recovery policy and the known low-memory-device refusal. Real-model testing is recorded separately; browser policy emulation is not physical-phone qualification.

A real 90-second run with emulated phone signals completed all 16 WebGPU segments, retained all 3,969,000 samples per channel, and exported a full 31,752,058-byte vocal WAV. Checked output samples were finite; there were no page errors. The pinned hash and 25% overlap remained unchanged. Wall time was 161.2 seconds, including 73.8 seconds loading the model/runtime. This used desktop hardware with phone policy/layout signals. Report: `experiments/results/long-mobile.json`.

## Verification, 16 December 2026

- TypeScript checks and production build passed. The complete unit/helper suite passed all 81 checks outside the restricted loopback sandbox.
- 59 focused unit checks passed, including device policy, cancellation during discovery, provider-only CPU retry, no retry after memory pressure, unchanged overlap, immediate worker termination and spectrum views.
- All three browser triage checks passed: rejection before decode/download, recovery after a real reload, and blocking a reported 2 GiB device.
- Playback/export/tempo browser checks passed. The broader 15-test run had 13 passes and two failures asserting an older landing-page heading during concurrent landing-page changes.
- Actual single-thread CPU inference of the existing 30-second synthetic fixture completed in 105.9 seconds including downloads. All four 1,323,000-sample stereo outputs matched the existing native-reference comparison results: 62.68–72.09 dB numerical SNR, identical to the previously recorded CPU results.
- Actual GPU inference with Careful memory settings completed in 43.5 seconds including downloads. Numerical SNR was 88.20–96.36 dB, identical to the previously recorded GPU comparison. The approved GPU profile identifier, pinned hash and 25% overlap were preserved.
- Both actual worker checks observed no uncaught page errors and no non-GET/HEAD audio transmissions.
- The complete app also passed a real GPU run under emulated phone policy signals at 390 px: separation, playback, all four reference-checked WAV downloads and no horizontal overflow. This run took 39.5 seconds, with no page errors or audio uploads.

All real inference ran in desktop Chrome on the existing development PC. Phone layout and policy signals can be emulated; physical phone memory limits and thermal/background behavior were **not** verified. Timings are single observations, not performance guarantees. Numerical parity on a synthetic fixture is not a musical separation-quality score.

Reproduce with Vite running, then `node scripts/smoke-inference.mjs wasm` and `node scripts/smoke-inference.mjs webgpu`. `AUDIO_LAB_BASE_URL` can point at the local test server. `scripts/smoke-device.mjs` exercises the full mobile-layout UI, actual inference, playback and downloads with emulated phone signals. Reports are in the ignored `experiments/results` directory.

## Deployment

Published on 16 December 2026 to https://stemify.kriv.workers.dev/#stems after Cloudflare device sign-in. Version: `4a964fbc-5ee8-4f35-a464-7d5d62b9b482`. The live response returned HTTP 200 with COOP, COEP and the intended CSP, and the version API confirmed the static-assets deployment. The first publish returned a Cloudflare 500 after asset upload; retrying the unchanged build succeeded.

The dedicated configuration in `deploy/static/cloudflare.config.ts` updates the existing static Worker without deploying the separate YouTube container work. Build with `npm run build`, then from `deploy/static` run `../../node_modules/.bin/cf deploy ../../dist` (use `cf.cmd` on Windows). Test with a local audio upload; the separate hosted YouTube API is not part of this deployment. Physical-phone memory qualification is still outstanding.

All three production browser-policy checks passed against the live URL: recording rejection before full decode/model download, recovery after reload, and refusal on a reported 2 GiB device. Reproduce with `npx playwright test --config playwright.production.config.ts`.

The full live GPU smoke also passed at 390 px with emulated phone signals: a fresh public model download, five-segment separation of the 30-second fixture, playback, and all four downloaded WAVs. All outputs retained 1,323,000 samples per channel and the existing 88.20–96.36 dB numerical reference parity. Total wall time was 140.0 seconds, including 90.8 seconds of model download/runtime preparation. There were no uncaught page errors, audio uploads or horizontal overflow. Report: `experiments/results/device-webgpu-live.json` (ignored). This is production-site verification in desktop Chrome, not physical-phone memory qualification.

## Full-resolution vocal pair update

The vocal-pair tool now uses the smaller Kim Vocal 2 model with the same 44.1 kHz Float32 recipe on phone and desktop. Four-stem separation keeps HTDemucs. Reported 2 GiB devices may run the vocal-pair tool; reports of 1 GiB or less are rejected. The four-stem threshold remains 2 GiB or less. These are admission checks, not guarantees of free RAM.

Phones select processing automatically and hide the processor settings panel. The separation loader shows the current stage, actual progress, elapsed time and an estimate after the first completed section. See [phone vocal quality](PHONE_VOCAL_QUALITY.md) for reference-source comparisons and browser parity evidence. The existing phone smoke script selects CPU/GPU through emulated device capabilities instead of the hidden desktop selector.
