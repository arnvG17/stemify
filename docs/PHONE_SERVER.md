# Mobile vocal removal

Desktop and laptop separation stays in the browser. The phone check runs only for Vocal Remover. It reads song metadata before decoding, estimates peak use for decoding, inference and playback, and takes the largest phase into account. Browser memory reports are coarse. These estimates cannot rule out a tab crash.

Automatic starts with the cleaner Open-Unmix model at 22.05 kHz. If there is room for two passes, four or more cores and at least 6 GiB reported memory, it can also run Spleeter for songs up to five minutes. A measured successful blend can qualify a 4 GiB device within its tighter memory budget. On a previous interruption the next Automatic attempt avoids the two-pass model. Manual choices stay local. Model speed is measured on real sections, saved per browser and model for seven days, and checked against the song length. The time target is five minutes or the input duration, whichever is longer. The first pass covers the entire recording, so skipping a costly second pass preserves both full-length tracks.

Encrypted estimates for each section are saved in the browser cache where available. Only the tab session keeps the decryption key. Reselecting the same file after a crash can restore sections if its decoded samples and model match. Cancel, clearing the recording and successful processing drop the key and request cache deletion. Abandoned caches older than one day are removed on a later visit.

## Extra isolation

Automatic and the manual phone models now default to Extra isolation. After releasing the model, the phone compares local vocal and backing energy in short overlapping stereo windows. It attenuates spill separately in each track. The worker keeps about three seconds of spectra and the margin needed for the next block. Turning this control off preserves the exact complementary two-track mix. The blend now gives Spleeter 60% and Open-Unmix 40%.

The independent cleanup reduced both leakage measures on all eight excerpts. The compact cleaner split measured median reductions of 1.44 dB in the vocal channel and 1.11 dB in the backing. The 60/40 blend measured 2.15 dB and 2.01 dB respectively. These compare cleanup on and off for the same model. Quiet details can be attenuated too. Median vocal SDR fell by about 0.24 dB for compact and 0.28 dB for the blend. The following table records the earlier comparison before this change.

## Reference comparison

Eight local stereo excerpts had separate reference vocals and backing. The leakage measure compares energy in bins where the unwanted source is more than four times as strong as the wanted source, using 2,048-sample Hann windows and a 512-sample hop at 22.05 kHz. The following are median paired changes from the original Open-Unmix output in dB. Lower leakage and higher vocal SDR are better.

| Model | Music in vocals | Vocals in backing | Vocal SDR |
| --- | ---: | ---: | ---: |
| Open-Unmix cleaner split | −0.21 | −0.27 | −0.07 |
| Spleeter two masks | −2.73 | −1.31 | +0.44 |
| Equal blend of cleaner split and Spleeter | −2.35 | −1.50 | +0.64 |
| Desktop Kim Vocal 2 | −4.74 | −6.38 | +3.51 |

The blend improved all three measures on all eight clips. These are short reference tests. Overlapping harmonics can still leak, and different songs may give different results. The comparison script takes paths to the experiments root, saved reference NPZ and Open-Unmix estimates, the Kim comparison folder, and FFmpeg. Audio, weights and reference outputs stay outside the release.

## Chrome timing check

Android emulation on a desktop, 4 GiB reported RAM, synthetic stereo MP3, Automatic with the compact model. Elapsed time includes selecting Remove vocals through playback becoming available. These are single runs under varying host load.

| Input | First run | Cached | Median absolute ETA error, first / cached |
| --- | ---: | ---: | ---: |
| 3 min | 53.5 s | 51.8 s | 2.2 / 6.3 s |
| 5 min | 79.5 s | 81.5 s | 8.9 / 12.4 s |
| 10 min | 136.1 s | 170.2 s | 11.7 / 36.0 s |

A separate 210.87-second local recording and an 18.99-second YouTube import passed the playback clock and both MP3 and WAV checks. Headless Chrome's default audio output sometimes stayed suspended. Those two tests used a silent Web Audio output. A short two-pass run also passed with the default output on both first and cached runs. An actual Android handset and a live server trial remain outstanding.

## Server fallback is disabled by default

Users can try the local models without any server account. The optional processor targets a dedicated Vercel Hobby account for personal, noncommercial use. Do not activate real uploads before verifying card-free access, the free allowance, measured performance, deletion and the mobile player against an actual test deployment. Only use test audio you are allowed to upload. Never enable paid overages.

Both sites proxy the same-origin phone endpoint to one Cloudflare Worker. A single SQLite Durable Object serializes capacity reservations before any audio leaves the client. Its ledger allows three active jobs and five machine starts over a rolling 31 days. The latter reserves the full possible lifetime of each two-core, 25-minute machine, including abandoned jobs. This is a conservative ceiling of 250 CPU minutes. The server also limits each upload to 64 MB and tracks transfers for playback and downloads. The ledger cannot see unrelated account usage. Check the [current Hobby quotas](https://vercel.com/docs/sandbox/pricing) before testing.

The coordinator sends only machine configuration and temporary credentials to the Vercel Function. Audio goes through Cloudflare to the sandbox after it is ready. Provisioning uses a fresh, nonpersistent machine and verifies the pinned Kim model. A per-job secret protects the machine endpoint. Session storage holds the processing key while the job is running. One claim replaces it with a fresh page-only key. Keys stay out of URLs. One compressed track at a time is fetched for playback. Saved exports survive expiry.

The machine removes the source after separation and removes the result directory five minutes after completion. The coordinator independently rejects expired credentials, revokes on page exit when the browser delivers that event, and retries failed cleanup on an alarm. Downloads already authorized may drain before shutdown. Mobile browsers can suppress page exit events. The independent time limit still applies.

## Trial configuration

1. Use a dedicated free project with the Vercel project root set to `deploy/phone`. The launch endpoint uses the project's Sandbox SDK credentials. Set a random `STEMIFY_LAUNCH_SECRET` in project secrets. Keep it out of client configuration.
2. Deploy the separate coordinator from `deploy/phone/wrangler.jsonc` with `LAUNCH_URL` pointing to the private launch endpoint, `LAUNCH_SECRET` matching Vercel, and a separate random `PROXY_KEY`. Set the latter as `PHONE_PROXY_KEY` on the Stemify Worker and Pages site. The current proxy target is the project's stemify-phone Worker hostname.
3. Test on an isolated preview with the coordinator's `HOBBY_VERIFIED` gate set to `yes` only after the account check. The browser build must also explicitly set `VITE_PHONE_SERVER=verified`. Production currently omits that setting. Both switches are required. Return the coordinator switch to `no` to block new server requests.
4. Check model startup, one-time consent and revocation, three simultaneous jobs and refusal of a fourth, connection loss, early cancellation, source deletion and the five-minute access cutoff. Confirm playback switching and all downloads on both sites and on physical Android Chrome. Review CPU and transfer use before enabling any public deployment.

## Checks

- `npm test` and `npm run build:deploy` cover unit tests and both production builds.
- `node scripts/check-phone-server.mjs` runs the real coordinator with local SQLite and simulated Vercel endpoints.
- `python scripts/check-phone-machine.py MODEL FFMPEG MP3` exercises the isolated inference service on loopback with local model weights, NumPy and ONNX Runtime.
- The Playwright server checks require a preview built with the server switch enabled, and the same setting on the test command. They intercept the phone API.
- `node scripts/validate-mobile-vocals.mjs SONG [VIDEO_URL]` runs real inference, exports and playback under Android browser emulation. Set `STEMIFY_VOCAL_TEST_MODEL=blend` for the combined model. `STEMIFY_SILENT_OUTPUT=1` uses Chrome's silent audio device for headless environments. It still renders the Web Audio graph.
- `node scripts/time-phone.mjs THREE_MIN FIVE_MIN TEN_MIN` records cold and cached wall times and median absolute ETA error with 4 GiB reported memory. Use local MP3 fixtures. Emulation cannot measure a physical phone's speed or available memory.
