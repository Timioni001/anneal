# Report

`demo.mp4`: 2:02.7, 1920x1080, 30 fps, H.264 High, AAC 48 kHz stereo at 192k, faststart, captions burned in, 11.6 MB.

## Voice

ElevenLabs, model `eleven_v4`, voice Chris (`iP95p4xoKVk53GoZ742B`), stability 0.5, similarity 0.75, the same for every line. River, Chris and Eric were tried on the same text. Whisper understood all three equally well, and Chris was closest to the target pace. `eleven_v4` has no speed setting, so the whole narration was slowed evenly to 0.92 with its pitch kept. No music.

## Checks on the final file

| Check | Result |
| --- | --- |
| Length and format | 122.67 s, all specs as asked |
| Loudness | -16.3 LUFS, highest peak -4.3 dBFS |
| Whisper (`small.en`) on the final audio | 2.7% word errors with the product name counted, about 0.4% without it. "Anneal" is heard as "Anil", and "Stripe" once as "striped" |
| Pace | 130 words a minute over the whole video, pauses included |
| One frame every 2 s | All looked at. No error screens, placeholders, personal data or blank frames. Captions sometimes cover a lower part of the page that is not being talked about |
| Voice, captions and action together | Every scene, after the fixes below |
| First 8 seconds | Names Anneal, says what it does, and shows a finished audit and its proofs |

**Fixed after round 1:** the paste happened about 3 seconds after it was spoken, and the failing test was on screen for under a second. Only those scenes were rendered again. Nothing is known to fail now.

## How it was filmed

- **Real footage: 100% of the running time.** On top are the drawn pointer, zooms, short labels and captions. The pointer follows the positions logged while filming, because the footage was recorded without one.
- **The app ran locally**, with its real interface, backend, browser checks, signing and verifier. The repo's own stand-ins replaced the Daytona sandbox host and Sentry, and a small local crawler that really fetches pages replaced Firecrawl. No model was used. The Activity tab and the "Open in Sentry" button are kept off screen for that reason.
- **The site being audited** is a test shop made for this video (`shop/`), with invented customers and a random fake key. It runs on a temporary Convex project that expires around Dec 28, 2026.
- **The numbers are real:** the first audit took 50 s and found 5 problems, score 14. The second took 27 s, score 100, 5 fixed. The downloaded test failed on the broken shop and passed on the fixed one.
- **Waits are cut**, never sped up: most of both audits and part of the first terminal run.

## Cut, and why

See "Not in the video" in `brief.md`. In short: anything that needs a key that is not set, anything only tested and not live, and Evolve, which is a different story.

## Worth knowing

- **ElevenLabs is on the free plan**, which normally asks for credit and does not include commercial use. Credit "elevenlabs.io" where the video is posted, or upgrade first and generate the voice again.
- **The GitHub repo is private.** Build Break needs it public.
- **Possible bug:** when Anneal's backend itself runs behind a proxy, its ownership check got an empty 404 from `*.convex.site` addresses. A local relay that sent a plain Host header fixed it, so the header is the likely cause, though that was not confirmed directly. The live site does not use a proxy.
- **Raw clips are not in git**, as asked, so the video cannot be rendered again from the repo alone.

## Tools

Remotion 4.0.551, ffmpeg 6.1.1, Playwright 1.63.0, Chrome for Testing 159.0.8154.112, Node 22.24.0, faster-whisper `small.en`, ElevenLabs `eleven_v4`.
