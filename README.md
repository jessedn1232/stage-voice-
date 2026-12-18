# Vital Voice

Live-event voice translation for an English-speaking presenter and a headphone-wearing audience, plus a one-phone interpreter for a face-to-face conversation.

English → Hungarian is the default pair. Sixteen languages sit in the same selectors — French, Spanish, German, Romanian, Italian, Brazilian Portuguese, Polish, Ukrainian, Mandarin, Russian, Japanese, Korean, Arabic, and Vietnamese — any pair can be flipped, and each listener can choose the language they hear. Arabic captions run right to left.

## Modes

- **Live Event Host** — one click creates a room code, a join link, and a QR code. **Show QR on stage** fills the screen for a projector or a Zoom share. Speech is segmented phrase by phrase. Listeners get the translation together.
- **Join with Headphones** — open `/listen/<roomCode>` on a phone. If the link does not name a language, a language-room lobby asks them to tap a room (English, Hungarian, Spanish, French, German, Romanian, and any other room the host left on). A direct link such as `/listen/<roomCode>?lang=hu` or `/listen/<roomCode>/hu` opens that room ready for AI voice and captions. They can switch rooms without leaving the event, pick a female or male voice, and search the full language list. **Tap to Start Headphone Audio** unlocks mobile playback. Lines play in that language, in order, with speed from 0.9× to 1.25×, an **AI Voice ON / Captions only** toggle, and replay. Listeners can ask a question and download the transcript.
- **Permanent room** — the host can name a room, such as `vital-team`, so the same link and QR work every meeting. Listeners who arrive first see “Waiting for the host to start” and connect when the room opens. A host secret kept in the browser lets the same host reclaim that name.
- **1-on-1 Interpreter** — tap the mic, read the translation on a large card, flip direction, and optionally hear it. Same glossary and voice pipeline as the room.

## Run it

```bash
npm install
npm run dev
```

Open http://127.0.0.1:5173. The API and WebSocket server run on port 8787 and the dev server proxies them.

Production, one process:

```bash
npm run build
npm start
```

Open http://127.0.0.1:8787.

## Keep awake

The hosted app at https://vital-voice.onrender.com runs on Render's free tier, which sleeps after 15 minutes without a request. `.github/workflows/keep-awake.yml` pings `GET /healthz` every 10 minutes (and can be run by hand from the Actions tab) so the process stays up. The probe returns plain `ok` and does no translation or voice work. GitHub may start a scheduled run later than the cron time. GitHub also disables scheduled workflows after 60 days without a commit or other repository activity; turn the workflow back on from the Actions tab.

## Neural AI Voice

Copy `.env.example` to `.env`.

- `OPENAI_API_KEY` — glossary-aware translation with `gpt-4o-mini`, speech with `gpt-4o-mini-tts`, and transcription from the microphone, audio interface, or Zoom device you select.
- `ELEVENLABS_API_KEY` — optional multilingual voice (`eleven_flash_v2_5` by default, or `eleven_multilingual_v2`). Set `VOICE_PROVIDER=elevenlabs` to prefer it when both keys exist. Set `ELEVENLABS_VOICE_ID` or the server uses the first voice on the account.

Restart the server. With a key, the badge in the header switches from **Free Live AI Voice** to **Neural AI Voice**.

## Free Live AI Voice

With no keys, Vital Voice still translates arbitrary speech and speaks it:

- The host and the 1-on-1 interpreter use the browser speech recognizer (Chrome, Edge, or Safari). Words show on screen as they are heard. Typed lines and **Send Demo Phrase** do not need a microphone.
- Translation calls Google Translate, then MyMemory if Google is unreachable, and uses the built-in phrasebook only when the server has no network. Glossary terms such as Vital Health stay spelled as written.
- Listeners hear a free neural voice (Microsoft Edge neural TTS, with Google Translate speech if that fails), served as audio from the server. If both are unreachable, the phone uses `SpeechSynthesis`. Each language has a female and a male Edge voice. Translations and speech audio are cached per line, language, and voice so a full room shares one call. Recognition locales cover `en-US`, `hu-HU`, `fr-FR`, `es-ES`, `de-DE`, `ro-RO`, `it-IT`, `pt-BR`, `pl-PL`, `uk-UA`, `zh-CN`, `ru-RU`, `ja-JP`, `ko-KR`, `ar-SA`, and `vi-VN`.

On iPhone, the hardware silent switch can mute browser speech. Neural audio plays through the normal audio element and is the reliable headphone path. The first tap is required either way. The badge reads **Browser Fallback** only after server speech synthesis has failed.

## Glossary

The editor starts with **Vital Health**, **VitalHealth Global**, **Vital Sense**, **Elite Pack**, and **Diamond**. Terms are stored in the browser and sent with the room. Neural translation replaces them with placeholders before the model sees the line, then restores the original spelling.

## Zoom

Open `/zoom` in the app for the short setup guide (also linked from the home page and the host page).

- **You are speaking.** Run the host page in Chrome on the same computer, turn on the microphone, and paste **Copy Zoom chat links** into the meeting. That message contains the lobby link and a direct link for each language room, plus a reminder to mute Zoom. Listeners open a link on their phones, use earbuds, and mute Zoom audio so the voices do not overlap.
- **Someone else is speaking.** On the host page choose **Zoom / tab audio**, then **Share Zoom Tab**. Chrome or Edge must share the Zoom web client tab with **Share tab audio** ticked (`getDisplayMedia({ audio: true, video: true })`). The browser speech recognizer cannot accept a tab stream, so this path transcribes on the computer with Whisper Tiny (`onnx-community/whisper-tiny` through `@huggingface/transformers`, quantized, single-threaded WASM, about 40 MB the first time). It does not call a paid API. Phrases are cut on a short pause, then transcribed, so they are not word-by-word like the microphone. Safari and Firefox cannot share tab audio. Stopping the share stops the source. Pause stops the share too; share the tab again after resume. Mute still keeps new lines on the host machine.
- **Zoom desktop app.** On Windows, share the entire screen and tick **Share system audio**. Mac cannot capture system audio this way. A free virtual cable also works: BlackHole on Mac, VB-Cable on Windows, set as the Zoom speaker and the system input, then use **Microphone** (or the input list when a neural key is configured).

With an OpenAI key, the microphone path can still pick a Zoom or interface device from the input list. Tab audio stays on the free on-device model either way.

## Tests

```bash
npm test
npm run typecheck
npm run build
```

Room creation, listener count, ordered broadcast, glossary protection, phrase segmentation, voice-activity cuts, the offline demo translation, and the neural path (with injected providers, no network) are covered.

Rooms, transcripts, and audience questions live in memory for 12 hours on one process. They disappear when the room ends or the process restarts. Run a single instance for an event. The host can pause the broadcast, mute the microphone, and see the total listeners plus a live count for each language room as people join, switch, or leave.

## Listener capacity

`scripts/loadtest.ts` opens one room and connects N headphone listeners spread across all 16 languages. Each listener follows the page: WebSocket join, a `hear` message for their language, then for every spoken line either plays the room clip or calls `POST /api/hear` with the female voice, then downloads the audio. The host sends a host secret and a line about every 4 seconds. The next line waits if the previous one is still being delivered.

Translation and voice for a line are shared per language and voice. Listeners who picked the room language and the default female voice share the broadcast clip. Everyone else shares one `/api/hear` result. The local run stubs Google Translate and Edge TTS (`VITAL_VOICE_MOCK=1`) and counts those calls. It also keeps the server near the Render free-tier shape: 10% of one CPU core, and the run stops if RSS crosses 512 MB.

```bash
npm run loadtest
npm run loadtest -- --steps 10,25 --lines 2
```

Mock timing defaults to 300 ms for translation, 700 ms for voice, and a 32 KB audio clip. Override with `VITAL_VOICE_MOCK_TRANSLATE_MS`, `VITAL_VOICE_MOCK_TTS_MS`, and `VITAL_VOICE_MOCK_AUDIO_BYTES`.

The production check is capped at 50 listeners and 5 spoken lines so it does not hammer Google or Edge:

```bash
npm run loadtest:live
```

That wakes https://vital-voice.onrender.com, then runs 10 listeners (2 lines), 25 (2 lines), and 50 (1 line). Do not raise those caps. `--lines` on a live run is the total number of spoken lines, still capped at 5. `--steps 50 --lines 1` sends one line to 50 listeners.
