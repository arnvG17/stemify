# Phone vocal separation validation

The Vocal Remover now uses Kim Vocal 2 at 44.1 kHz stereo on both phone and desktop. It replaces the lower-rate phone Open-Unmix path and the previous HTDemucs vocal-pair path. The four-stem tool continues using HTDemucs.

The model is pinned by revision, size and SHA-256 in `src/models/registry.ts`. Its original weights and graph operations are unchanged. A verified model receives two declared time-dimension changes for a 128-frame window. The same window, 25% overlap and Float32 processing are used by GPU and CPU. CPU vocal runs use a smaller dedicated WASM runtime and automatic threading. No audio is uploaded.

## Single-pass bleed reduction

Each model output is cleaned before the inverse transform. Both channels share a smooth gain based on vocal and backing energy in a five-frame by five-bin neighborhood. The instrumental uses the original recording minus the cleaned vocal. The extra two scratch buffers use 3 MiB per worker, and the number of inference sections stays the same.

We compared eight real browser WAV pairs against the previous release on the same eight clips described below. For vocals, we measured unwanted energy in bins where the reference voice was at least 20 dB below the backing. For instrumentals we reversed the roles. We used a 4,096-sample Hann window with a 1,024-sample hop. Mean spill reduction was 0.48 dB in the vocal track (8 of 8 improved) and 0.16 dB in the instrumental (7 of 8 improved, one worsened by 0.024 dB). Median vocal SDR moved from 9.321 to 9.316 dB. All pairs summed to the decoded input within 6e-8 amplitude. These metrics measure spill in source-dominated regions and overall reconstruction error. Voices and instruments that overlap can still be audible in each other.

For clip 02, the Chromium phone CPU and desktop GPU estimates agreed at 123.08 dB numerical SNR for vocals and 125.32 dB for backing. The phone profile ran three sections on both builds. The 6.8-second clip took 52.72 seconds before and 27.99 seconds after on a computer with varying load. The cleanup alone took 26-29 ms per warmed section over nine runs on this machine. Device speed varies.

Use separate folders for input mixtures and exported estimates by setting `STEMIFY_BENCHMARK_INPUTS` and `STEMIFY_BENCHMARK_RESULTS` before running the browser benchmark.

## Previous single-pass reference scores

Eight local 6.8-second stereo mixtures were reconstructed from the supplied isolated vocal, bass, drum and other streams. All scores use the same 44.1 kHz reference. Older phone estimates were resampled from 22.05 kHz before comparison. The previous desktop and new desktop estimates are actual WebGPU browser WAV downloads. Native CPU estimates were separately checked against the new browser implementation.

Vocal SDR is `10 log10(sum(reference²) / sum((estimate − reference)²))`, without scale fitting or time shifting. Higher is better.

| Clip | Previous phone | Previous desktop | New browser |
| --- | ---: | ---: | ---: |
| 00 | 12.712 | 15.594 | 17.254 |
| 02 | 6.515 | 7.792 | 9.681 |
| 04 | 4.207 | 6.180 | 8.104 |
| 06 | 4.762 | 9.117 | 11.256 |
| 08 | 5.978 | 8.502 | 10.329 |
| 09 | 5.560 | 7.623 | 8.961 |
| 12 | 4.591 | 5.267 | 7.715 |
| 16 | 6.471 | 7.471 | 7.974 |

The new browser median is 9.321 dB, versus 7.708 dB for the previous desktop output. It improves all eight clips. New browser/native agreement is at least 119.6 dB numerical SNR. This small reference set does not establish perfect isolation or superiority on every song.

## Phone and desktop parity

A real CPU/WASM conversion in a Chromium Pixel 7 profile produced the same 299,880 stereo samples at 44.1 kHz as the desktop GPU conversion. Vocal agreement was 120.29 dB numerical SNR, with 17.254 dB reference SDR on both. Adding the two phone downloads reconstructs the original mixture within 2.99e-8 sample amplitude. The warmed two-thread phone path completed that clip in 31.85 seconds on the test computer.

Native process peak RSS was 686.5 MiB with 128 frames versus 1235.7 MiB with 256 frames. Those figures describe the native evaluation process, not a physical phone or the complete browser. Browser tabs require additional memory.

## Full-length music check

A 90-second music recording completed 43 real inference sections on both Android CPU/WASM and desktop WebGPU paths. Each exported both complete 3,969,000-sample stereo tracks at 44.1 kHz. Every downloaded sample was finite, with no page errors or audio uploads. Phone/desktop numerical agreement was 117.06 dB for vocals and 112.28 dB for instrumental.

Observed wall times were 811.24 seconds for the CPU phone profile and 553.98 seconds for desktop WebGPU while other validation work ran on the same computer. These are functional and numerical checks, not a controlled speed comparison or a prediction of physical-phone timings.

## Reproduce

Run a development server on port 5200. Prepare the pinned vocal model with `node scripts/download-model.mjs vocals`. Then run:

```sh
node scripts/benchmark-phone-separation.mjs phone path/to/audio.mp3
node scripts/benchmark-phone-separation.mjs desktop path/to/audio.mp3
```

Set `AUDIO_LAB_BASE_URL` to target a production preview or deployed site. The phone profile forces CPU, reports 4 GiB memory and uses Android touch layout. It performs real model inference, downloads both WAVs, checks the pinned model/sample rate, and rejects page errors or audio uploads. Without a file argument it uses locally prepared reference mixtures.

Raw audio, weights and detailed reports stay in ignored `experiments/results/vocal-quality`; they are excluded from Git and deployment. Phone emulation validates the mobile code path, not physical-phone speed, available RAM or thermal behavior.
