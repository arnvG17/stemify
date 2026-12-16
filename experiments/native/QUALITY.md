# Real-recording separation comparison

These experiments run the existing browser application and native model
references on identical PCM. They do not introduce a native app backend.
Keep user audio, model weights, environments and generated results out of Git.

## Preparation

Start the development server on a dedicated port:

    npm run dev -- --port 5183

Decode a supplied local recording once with the application's decoder:

    node scripts/quality-browser.mjs --prepare "C:\path\recording.mp3"

Set AUDIO_LAB_BASE_URL to http://127.0.0.1:5183/ before browser commands.
Preparation writes input.json, source.wav and three exact 30-second excerpts
under experiments/results/dermot-quality. The decoded sample count is
authoritative; compressed-file metadata duration may differ.

Use a separate Python 3.11 environment. Install torch 2.4.1+cpu and torchaudio
2.4.1+cpu from https://download.pytorch.org/whl/cpu, followed by
requirements-quality.txt. Package installation caches may need a local
directory outside OneDrive on Windows. No system Python changes are required.

    node scripts/quality-download.mjs
    python experiments/native/quality.py --method identity

The downloader verifies the official Demucs checkpoint hash prefixes, records
full SHA-256 digests, and pins the RoFormer reference-code commit. The RoFormer
checkpoint's recorded digest identifies the downloaded artifact; it is not an
independently supplied publisher signature. Upstream notices are retained.

Create environment.json inside the results directory with the absolute native
Python executable in its python property. Record installed package versions
in requirements-lock.txt alongside it.

## Runs

    node scripts/quality-browser.mjs --backend webgpu --tool stems --scope excerpts
    node scripts/quality-browser.mjs --backend webgpu --tool vocals --scope excerpts
    python experiments/native/quality.py --method onnx --scope excerpts
    python experiments/native/quality.py --method pytorch --scope excerpts
    python experiments/native/quality.py --method reference --scope excerpts
    python experiments/native/quality.py --method roformer --scope excerpts
    python experiments/native/quality.py --method ft --scope excerpts

Use --scope full for each full-length run. Native models use four CPU threads,
FP32 inference and batch size one. Baseline runs reproduce the app's 25%
overlap, padding, normalization and weighting. FT runs use the official
source-specific checkpoints, 75% overlap, four seeded shifts and reference
triangular weighting. RoFormer uses the checkpoint's eight-second chunk,
75% overlap, reflected borders and tapered overlap-add.

The user selected the current browser WebGPU output after listening. The
remaining native candidates were stopped. The website now fixes both tools to
that same model, WebGPU and 25% overlap, and starts preview with vocals soloed.
Earlier CPU browser results remain historical comparison artifacts; the current
website does not expose CPU separation or automatic CPU fallback.

quality-suite.mjs now verifies both website tools against the selected full-song
reference, using the original MP3 and the default website controls. Set
AUDIO_LAB_BASE_URL to a running production preview to check the built site.
The suite checks engine/profile metadata, initial vocal solo, exclusive solo
switching, playback, WAV lengths and exact exported-file hashes. It records
suite-status.json, per-phase logs and suite-events.jsonl. --from can resume a
website verification phase. The report separates completed historical native
comparisons from website verification; no unfinished candidate run is a pass.

    node scripts/quality-suite.mjs
    python experiments/native/quality_report.py

## Interpretation

The identity check compares every learned parameter, including transposed ONNX
matrices, against official HTDemucs. First-chunk NPZ files separate waveform,
STFT, frequency prediction, time prediction and combined output differences.

comparison.json validates exported samples and reports unshifted waveform SNR,
correlation, maximum error and mixture reconstruction. These measure numerical
agreement, not separation accuracy. Original isolated sources are unavailable.

listening/index.html contains deterministic blinded, RMS-matched excerpts with
shared peak headroom and a model reveal control. Full-length WAVs preserve
unnormalized Float32 model samples. Vocal complements reconstruct the input
up to Float32 rounding; four independently predicted stems need not sum
exactly to the input.

Do not claim that ringing disappeared without listening evidence. Changing
models, overlap and shifts together tests the complete quality profile; it
does not attribute any improvement to one of those factors individually.
