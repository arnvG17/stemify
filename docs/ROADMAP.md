# Feature list

## Current application

- Single-song studio with Stem Splitter, Vocal Remover and BPM & Key.
- Dark Spotify-inspired UI with local Geist Sans and Geist Mono, large colored waveforms and shared bottom playback.
- Four-stem and vocal/instrumental separation using the fixed HTDemucs WebGPU profile.
- Per-stem volume, mute and exclusive solo, plus individual original-level stem downloads.
- Final mix export using current mixer settings; WAV and MP3 downloads as individual audio files.
- BPM/key estimation and manual correction; independent tempo/pitch processing.
- Automatic excerpt previews after settings changes, with full-song transformation on Download.
- Cancellation, revision checks, model-only caching and explicit audio clearing.
- Optional paired local YouTube helper, public-video validation, progress and temporary-file cleanup.

The app opens on a hero page, with Open Studio navigation and illustrative demos on all three tools. There is no batch queue, folder export, audio ZIP export or persistent mixer-preset feature. The helper remains a downloadable ZIP source installer.

## Later qualification and additions

- Wider music listening fixtures, repeated long-song runs and additional GPU/device coverage.
- Weight provenance and corresponding-source review before a public binary release.
- Qualified FT/RoFormer/six-stem alternatives.
- Integer PCM WAV, FLAC export, model download resume and optional PWA.
- Persistent mixer presets only if separately requested.

Earlier numerical and ten-minute separation measurements remain documented in [BENCHMARKS.md](BENCHMARKS.md). They describe the processing profile and historical checks, not validation of every new interface flow.
