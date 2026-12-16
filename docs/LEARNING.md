# Follow the samples

The useful learning path is to trace one small WAV through the actual implementation. Run `npm run dev`, choose **Try a test clip**, and keep browser developer tools open.

## 1. A file becomes PCM

Read `src/core/decode.ts`. `parseBlob` reads format metadata before full decoding. The chosen OfflineAudioContext rate determines decoded PCM rate. `getChannelData` gives floating-point samples, not compressed file bytes. A three-second stereo input at 44.1 kHz becomes two arrays of 132,300 samples.

Experiment: compare the source rate and result rate for a 48 kHz WAV in each tool. Tempo processing uses 48 kHz; separation uses 44.1 kHz. Understand why resampling back cannot recover lost model bandwidth.

## 2. Analysis and musical uncertainty

Read `src/analysis/analyse.ts`. A mono analysis copy is separate from the stereo audio used for rendering. Essentia's native vectors have explicit `.delete()` calls. The analysis result is an estimate; half/double tempo and relative major/minor errors are common.

Experiment: use a click track at 100 BPM and a pitched tone. Check that a pitched tone's inferred key is not treated as proof of an entire song's harmony. Correct the label manually and confirm the original samples have not changed.

## 3. Independent tempo and pitch

Read `src/dsp/stretch.ts`. Duration depends on original BPM / target BPM. Frequency transposition depends on `2 ** (semitones / 12)`. The stretcher consumes and produces different block lengths, with explicit input/output latency handling.

Experiment: pitch a 440 Hz tone up 12 semitones. It should become 880 Hz with the same duration. Then change only the BPM: duration changes while the 440 Hz pitch remains. `tests/browser/app.spec.ts` checks both properties using real WASM output.

## 4. Waveforms become model tensors

Read `src/inference/separate.ts` and the small spectrogram helpers in `src/vendor/demucs-web`. This graph needs a stereo waveform `[1, 2, 343980]` and real/imaginary frequency planes `[1, 4, 2048, 336]`. Flattening order matters: channels, bins and frames are not interchangeable.

Experiment: inspect the ONNX session's inputs and outputs in the native script. Verify exactly where time-domain and frequency-domain predictions are added. Using only the time-domain branch loses a meaningful part of the model output.

Read `src/inference/normalization.ts` for reversible global mean/scale normalization. It follows the reference mono scale for ordinary stereo. If opposing stereo channels cancel almost completely when averaged, it uses stereo energy instead of amplifying real audio by millions of times. The same scale is reversed for every stem; it does not independently peak-normalize them.

## 5. Segments become a continuous track

Read `src/inference/segments.ts`. Process fixed-size overlapping windows, accumulate weighted output, divide by accumulated weights, and trim the padded final segment. Positive endpoints preserve the first and last samples.

Experiment: use the identity reconstruction test before involving a neural network. Introduce an impulse exactly at a boundary and confirm it survives. A visually smooth waveform alone does not prove correct reconstruction.

## 6. Runtime and memory ownership

Read `src/workers/processing.worker.ts` and `src/queue/engine.ts`. Transfer a buffer and inspect its old `byteLength`: it is detached. The worker owns the inference session; results return with transferred ownership. Cancelling a blocked WASM call requires worker termination.

Experiment: cancel a separation, immediately replace the source, and verify stale messages cannot complete the cancelled job. Clear audio, then clear models separately. Explain which allocations each action releases and why the browser may retain a WASM heap until the worker ends.

The session owns one source and one processed result. Source replacement, tool changes and cancellation invalidate outstanding work. Settings revisions invalidate tempo previews and their listening approval. A preview renders only the first 60 seconds of the source; full transformation starts when Download is requested.

## 7. Playback and exports

Read `src/playback/transport.ts`. All stems start at one AudioContext timestamp and offset. Solo, mute and gain come from shared mixer state and also determine the final mix. The separate listening-volume control affects playback only. Read `src/export/wav.ts`: format code 3 denotes IEEE float; samples above 1.0 remain representable in the file.

Experiment: export a 1.25-amplitude sample and read it back. It must remain 1.25, not become 1.0. Mixing, WAV writing and MP3 encoding use bounded blocks, without allocating a second full-length mixed recording. MP3 encoding scans the mixed peak before applying a uniform attenuation when needed. Individual stem downloads use unity gain.

## 8. Evidence before upgrades

Run the native/browser experiment scripts and read `docs/BENCHMARKS.md`. Numerical parity asks whether two implementations execute the same model similarly. Separation quality asks how close the model's outputs are to real sources. Those require different evidence.

Before adding RoFormer, six stems or reduced precision, repeat the exact tensor, memory, parity and listening work with that candidate. Keep unsupported profiles out of the main interface.
