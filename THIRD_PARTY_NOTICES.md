# Third-party notices

Audio Lab's source is AGPL-3.0-only. This notice does not relicense any upstream work or model checkpoint.

| Component | Upstream | Terms |
|---|---|---|
| React / React DOM | https://github.com/facebook/react | MIT |
| ONNX Runtime Web | https://github.com/microsoft/onnxruntime | MIT |
| Essentia.js 0.1.3 | https://github.com/MTG/essentia.js | AGPL-3.0; underlying Essentia retains its own notices |
| Signalsmith Stretch 1.3.2 | https://github.com/Signalsmith-Audio/signalsmith-stretch | MIT, Geraint Luff / Signalsmith Audio Ltd. |
| wasm-media-encoders 0.7.0 | https://github.com/arseneyr/wasm-media-encoders | MIT wrapper; bundled LAME retains GNU Library GPL terms |
| LAME MP3 encoder | https://github.com/arseneyr/lame | GNU Library General Public License v2 or later; see public/licenses/LAME-COPYING.txt |
| Satoshi | https://www.fontshare.com/fonts/satoshi | ITF Free Font License 2.0; see public/licenses/Satoshi-FFL.txt |
| Instrument Serif | https://github.com/Instrument/instrument-serif | SIL Open Font License 1.1; see public/licenses/InstrumentSerif-OFL.txt |
| @swc/helpers | https://github.com/swc-project/swc | Apache-2.0; see public/licenses/swc-helpers.txt |
| zip.js | https://github.com/gildas-lormeau/zip.js | BSD-3-Clause |
| hash-wasm | https://github.com/Daninet/hash-wasm | MIT |
| music-metadata | https://github.com/Borewit/music-metadata | MIT |
| Phosphor React | https://github.com/phosphor-icons/react | MIT; public/licenses/Phosphor-MIT.txt |
| Lenis | https://github.com/darkroomengineering/lenis | MIT; public/licenses/Lenis-MIT.txt |
| Framer Motion | https://github.com/motiondivision/motion | MIT; public/licenses/Motion-MIT.txt |
| Demucs Web FFT helpers | https://github.com/timcsy/demucs-web | MIT; full notice in `src/vendor/demucs-web/LICENSE` |
| Demucs architecture | https://github.com/facebookresearch/demucs | Upstream repository MIT |
| Kim Vocal 2 / MDX-Net | https://github.com/KimberleyJensen/kmdx-net_music-source-separation | Author's public use permission in issue #3; UVR distribution credits and provenance in public/licenses/UVR-MDX-NOTICE.txt |
| Optional helper: yt-dlp | https://github.com/yt-dlp/yt-dlp | Upstream Unlicense; standalone bundles retain their own third-party terms |
| Optional helper: FFmpeg Windows essentials | https://www.gyan.dev/ffmpeg/builds/ | Upstream build GPLv3; installer retains the archive license |
| Optional portable Node.js | https://nodejs.org/ | Upstream Node.js license and included third-party notices retained from the archive |

## Vendored code and runtime adapters

Demucs Web is pinned to commit `617385fbf5883b04a2e6f474be63ed4d93f4e44c`. `fft.js` and `constants.js` are copied unchanged. `spectrogram.js` contains the input preparation and reconstruction helpers from upstream `processor.js`; its processor class is omitted because Audio Lab owns queue, session and buffer lifetimes.

`scripts/prepare-runtime.mjs` retains the generated Signalsmith kernel prefix from its pinned npm package. Its upstream audio-worklet wrapper is omitted; Audio Lab calls the same kernel from a worker.

The same script replaces five Essentia-generated JavaScript binding factories with equivalent closures/Reflect.construct to avoid CSP `unsafe-eval`. It also replaces the pinned ONNX loader’s generated method-caller factory with a closure. Compiled DSP and ONNX WASM bytes are unchanged. Source and reproducible adapter steps are available in this repository and its pinned dependency lockfile. Preserve upstream notices when redistributing runtime files. Corresponding upstream Essentia source/build provenance must be reviewed before a public binary release.

## Current model asset

- Source: `timcsy/demucs-web-onnx` on Hugging Face.
- Revision: `92e33df61cfc9eb820272aaa62d2ef6dcf4d950d`.
- File: `htdemucs_embedded.onnx`, 180,534,758 bytes.
- SHA-256: `e5e425c17683f163a472462eb5f5a4ffcd11c31858d57fbd0833b012d8b88077`.
- Upstream implementation identifies it as Meta HTDemucs and publishes its integration under MIT.
- The asset repository does not provide a model card or explicit asset license. Do not treat the code's MIT license as a verified independent grant for every converted weight file. Public model redistribution is a release gate. Local experiments fetch the existing public artifact; no model file is committed or bundled into the application.

The initial StemSplit waveform-graph experiment uses its exact pinned model and hash as recorded in benchmark artifacts. It is not the current runtime profile and is not distributed in `dist`.

## MP3 encoding and local fonts

MP3 uses the unmodified wasm-media-encoders 0.7.0 package and its standalone `wasm/mp3.wasm` file. The wrapper MIT notice is copied to `public/licenses/wasm-media-encoders.txt` alongside the font and SWC helper notices. The MP3 binary remains a separate replaceable asset loaded by `src/workers/export.worker.ts`. The package is pinned by integrity in package-lock.json.

Corresponding encoder source and build instructions: https://github.com/arseneyr/wasm-media-encoders/tree/v0.7.0 (Makefile, wrapper, and LAME submodule). LAME source: https://github.com/arseneyr/lame. To replace the encoder, rebuild it with that upstream recipe, replace the npm package WASM asset, and rebuild Stemify. The application source and lockfile describe the complete calling interface; this task does not change upstream DSP or encoder source. Preserve these sources and notices when redistributing a built application.

zip.js remains a build dependency for packaging the optional YouTube helper source installer. It is no longer used for browser audio exports.

YouTube MP3 cover art uses browser-id3-writer 6.4.0 (MIT), bundled in the browser. Its notice is included at `public/licenses/browser-id3-writer.txt`. The thumbnail is stored in an ID3v2.3 front-cover frame; audio is not re-encoded.

Mobile vocal removal downloads the [Open-Unmix UMX-HQ vocals ONNX export](https://huggingface.co/MixDirective/open-unmix-umxhq-vocals-onnx/tree/e06097d3193a4c3168b5ddd2a479a680b1176c16), distributed upstream under the MIT license (© 2019 Inria). The pinned asset is 35,623,512 bytes with SHA-256 `f27742bb52b24cb039614dc76d0764e279df3eb2a9d6daa82c6daee3369ec747`. The build serves the unchanged CPU-only WASM runtime from the pinned ONNX Runtime Web package.

The optional MDX23C model is the MIT-licensed [URKTV fast-v2 vocal separator](https://huggingface.co/urktv/urktv-separation/tree/93e25bf6c6b83d1a919caef7d60327c6e6740200), based on KUIELab's TFC-TDF v3. The pinned 24,030,061-byte download is verified before the worker adjusts its time dimension from 256 frames to 64. The adjustment preserves the model weights. The model card credits URKTV, KUIELab, and the upstream training project.

## Spleeter 2stems

The optional mobile blend loads the [Deezer Spleeter](https://github.com/deezer/spleeter)
two-stem models from [the sherpa-onnx conversion](https://huggingface.co/csukuangfj/sherpa-onnx-spleeter-2stems/tree/7001ba316a615cacddb3f9ef3ec416661a277e26).
Stemify verifies each graph before reducing its input window in memory.
The model files are fetched separately and are not bundled with the website.

MIT License

Copyright (c) 2019-present, Deezer SA.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
