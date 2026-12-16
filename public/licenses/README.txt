Stemify third-party notices

MP3 encoding uses unmodified wasm-media-encoders 0.7.0 (MIT wrapper) and its separate LAME WebAssembly binary (GNU Library General Public License v2 or later).

Wrapper notice: wasm-media-encoders.txt
LAME license: LAME-COPYING.txt
Pinned encoder source and build instructions: https://github.com/arseneyr/wasm-media-encoders/tree/v0.7.0
The LAME source revision is pinned by the submodule in that source tree: https://github.com/arseneyr/lame
To replace the standalone MP3 asset, rebuild that upstream source using its Makefile, replace wasm/mp3.wasm in the pinned npm package, and rebuild Stemify. The caller is src/workers/export.worker.ts in the application source.

Satoshi is from Fontshare. License: ITF Free Font License 2.0, copied in Satoshi-FFL.txt. Source: https://www.fontshare.com/fonts/satoshi

Instrument Serif is by Instrument. License: SIL Open Font License 1.1, copied in InstrumentSerif-OFL.txt. Source: https://github.com/Instrument/instrument-serif

SWC helpers use Apache-2.0, copied in swc-helpers.txt. Source: https://github.com/swc-project/swc

The application is AGPL-3.0-only. The repository THIRD_PARTY_NOTICES.md records the remaining audio libraries and model provenance. Each component retains its own terms.

Phosphor React icons (https://github.com/phosphor-icons/react), Lenis (https://github.com/darkroomengineering/lenis) and Framer Motion (https://github.com/motiondivision/motion) use MIT licenses, copied respectively in Phosphor-MIT.txt, Lenis-MIT.txt and Motion-MIT.txt.
