# Diagnostic results — 15 December 2026

Hardware reported by the execution host: Intel Core i5-1155G7, 8 logical processors, approximately 15.8 GiB RAM. Tests ran in local Chrome on Windows. Runtime: ONNX Runtime 1.31.1. Numerical parity uses a synthetic 30-second fixture; the separate ten-minute stress run repeats that fixture. These are single-run observations on one device, not general performance guarantees.

The fixture is generated from tones, a chord, a bass and synthetic percussion. It is freely reproducible from `experiments/native/benchmark.py`. It is deliberately not presented as music-quality evidence.

| Path | Threads | Load/preparation | Inference | Notes |
|---|---:|---:|---:|---|
| Initial waveform graph, native CPU | 4 | 7.63 s | 31.22 s | About 5.06 GB peak native process memory |
| External-FFT graph, native CPU | 4 | 2.68 s | 43.66 s | About 5.37 GB peak native process memory; NumPy FFT/reconstruction included |
| External-FFT graph, browser WASM | 1 | 2.97 s | 101.17 s | Worker elapsed 104.33 s; test wall time 106.86 s |
| External-FFT graph, production browser WebGPU | CPU coordinator: 1 | 181.52 s including public download | 34.08 s | Wall time 216.17 s; strict CSP and public CDN download passed |

The browser and native thread counts differ, so this is not an equal-thread runtime speed comparison. CPU model delivery was local and verified against the pinned SHA-256. The production GPU run used the public CDN; its first-use load value combines network transfer and runtime setup, rather than isolating download speed.

## CPU numerical parity

All four outputs retained 1,323,000 samples per channel at 44.1 kHz. Waveform SNR against the independent native ONNX/NumPy reference:

| Stem | SNR | Maximum absolute sample error |
|---|---:|---:|
| Drums | 72.09 dB | 0.00026308 |
| Bass | 65.79 dB | 0.00025527 |
| Other | 67.22 dB | 0.00018043 |
| Vocals | 62.68 dB | 0.00000838 |

The production WebGPU run also compared the actual downloaded WAVs against the same native reference: drums 96.36 dB, bass 89.61 dB, other 90.75 dB, vocals 88.20 dB waveform SNR. All outputs retained the expected sample count. No uncaught page errors or POST/PUT requests were recorded. These values remain implementation-parity measurements, not separation-quality scores.

The two-second vocal-pair test produced 88,200 samples per channel at 44.1 kHz. Vocals plus instrumental reconstructed the original mixture with maximum absolute error `2.96e-8`. A following job cancelled in 105 ms and did not later complete from a stale worker event.

Production BPM/key and DSP smoke checks passed with the same strict CSP. Twenty-eight unit checks and seven browser integration tests cover the remaining fast acceptance checks, including removal during decoding, overlapping analysis requests, stale events after cancellation, folder-result ownership, playback resume races, stereo phase cancellation and fallback model-cache reuse. The cache regression also passed against the real browser Cache API without a model network request.

These are **reference parity** values. They are not source-separation SDR, SI-SDR against ground-truth music, or listening scores. The browser test recorded no uncaught page errors and no POST/PUT audio transmissions. The interface remained accessible while inference ran.

The first browser harness sent a complete model as one debugging-protocol payload and closed unexpectedly. That harness was replaced with streamed HTTP model delivery. This event does not establish that the initial model was intrinsically impossible in the browser.

## Ten-minute WebGPU stress run

The completed run used a real 600-second stereo Float32 WAV, made by repeating the self-created fixture. It processed all 103 overlapping segments with standard 25% overlap. Model delivery was local; this is not a public-download speed test.

| Measurement | Observed result |
|---|---:|
| Model preparation | 21.81 s |
| Segmented inference, including FFT work | 622.37 s |
| Worker total, including reconstruction | 647.08 s (10 min 47 s) |
| Wall time, including playback and four exports | 738.95 s (12 min 19 s) |
| Output sample rate | 44,100 Hz |
| Samples per channel, each stem | 26,460,000 |
| Bytes per exported stereo Float32 WAV | 211,680,058 |
| Maximum automated status-query latency | 41 ms |

All four WAV exports passed full finite-sample and exact-length checks. Synchronized playback started and paused, the help dialog remained usable during inference, and clearing temporary audio removed the player. There were no uncaught page errors and no non-GET/HEAD network requests. This establishes one long-file completion/export test, not musical listening quality or native ten-minute numerical parity.

The observer recorded a peak summed Chrome working set of 6,468,386,816 bytes (about 6.02 GiB) and private commit of 6,910,296,064 bytes (about 6.44 GiB). These describe the test-owned Chrome process tree. Summed working sets may count shared pages more than once; GPU allocation and whole-system memory were not independently measured.

Reproduce with `node scripts/stress-browser.mjs 600 webgpu` after generating the native fixture. Reports and screenshots are written to the ignored `experiments/results` directory. Earlier interrupted runs and the harness's remote-download-method failure are not counted as completed stress tests.

## YouTube importer verification

The optional helper was installed on Windows x64 using yt-dlp 2026.12.12, checksum-verified FFmpeg essentials and Node 22.19.0. A live YouTube import of Blender's [Big Buck Bunny upload](https://www.youtube.com/watch?v=YE7VzlLtp-4) completed: `Big Buck Bunny.mp3` appeared in the regular queue and decoded for browser preview, with no uncaught page errors. The old `BaW_jenozKc` test upload returned unavailable; that failure was shown in the interface and was not treated as a pass.

The updated fast suite passes 44 unit/helper checks and 10 browser tests. Helper tests use actual child processes with deterministic metadata/audio fixtures to verify authentication, origins, DNS-rebinding Host rejection, per-origin job ownership, URL validation, duration limits, cancellation and temporary-directory deletion. Browser tests import a real generated MP3, render it through the existing tempo pipeline, validate its WAV sample count, exercise cancellation, show unavailable-video errors and check mobile width.

The live test verifies one public-video path on this computer; it is not a promise of universal YouTube availability. The Windows installer completed with the existing Node installation. Its portable-Node bootstrap branch and macOS/Linux manual setup still require clean-machine qualification. The production preview also passed authenticated browser-to-helper connectivity under its CSP, served the installer as a valid ZIP, and recorded no uncaught page errors.

## Remaining release qualification

- Native PyTorch comparison using the same original checkpoint.
- Licensed musical fixtures across the requested genres, with subjective listening and ground truth where available.
- CPU-only long-file runs, repeated long-song batches and additional recordings/devices; the single ten-minute GPU test above does not qualify every combination.
- Repeated-job memory plateau, cancellation under sustained inference, cache eviction and additional devices.
- Public CDN redirect/CORS validation under the production origin.
- GPU and vocal-pair reports are written by their experiment scripts; retain their measured results separately.

## Selected website GPU profile — 15 December 2026

A supplied 212.401632653-second stereo MP3 was decoded once for the native/browser controls. Every one of the official HTDemucs checkpoint's 41,984,456 learned parameter elements matched the current ONNX weights exactly, including transposed exported matrices. Three 30-second excerpts and full-length baseline runs were retained as diagnostic artifacts.

The user selected the full browser WebGPU vocal output after listening. Both website separation tools now use that exact pinned model and GPU configuration: WebGPU, 25% overlap, one prediction per segment, stereo Float32 output at 44.1 kHz. CPU separation fallback and the alternate overlap control have been removed from the website. Native candidate experiments were stopped after that selection; unfinished candidates are not counted as completed tests.

The built production website was tested with its normal streamed public-model download and production CSP. The original MP3 was submitted through the ordinary file picker without manually choosing an engine. All six exported WAVs matched the earlier GPU reference files by SHA-256. Each retained 9,366,912 samples per channel.

| Production tool | Validated exports | Exact reference matches |
|---|---:|---:|
| Stem Splitter | 4 | 4 |
| Vocal Remover | 2 | 2 |

The test also verified initial vocal-only monitoring, switching solo to another stem and back, play/pause, actual WebGPU/profile metadata, and the populated mobile player. Monitoring does not change the exported PCM. The player previously enabled all stems together by default; it now starts separated results with vocals soloed.

Validation: 51 unit/helper checks, 12 fast browser checks, TypeScript and the production build passed. The existing BPM, independent tempo/pitch and YouTube-import regressions passed. No BPM or tempo DSP code was changed.

The earlier ringing output and its settings were not provided, so this does not establish a cause for that earlier result. User approval applies to this recording and profile; it is not a dataset SDR score or a broad device qualification. Historical CPU/browser timings above describe earlier experimental paths, not a currently exposed website CPU-separation option.

Detailed source hashes, per-track WAV hashes, profile/engine metadata and comparisons are written to the ignored experiments/results/dermot-quality directory.

