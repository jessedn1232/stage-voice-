# Vital Voice

Live-event voice translation for an English-speaking presenter and a headphone-wearing audience, plus a one-phone interpreter for a face-to-face conversation.

English → Hungarian is the default pair. French, Spanish, German, and Romanian sit in the same selectors, any pair can be flipped, and each listener can choose the language they hear.

## Modes

- **Live Event Host** — one click creates a room code, a join link, and a QR code. **Show QR on stage** fills the screen for a projector or a Zoom share. Speech is segmented phrase by phrase. Listeners get the translation together.
- **Join with Headphones** — open `/listen/<roomCode>` on a phone. Pick English, Hungarian, French, Spanish, German, or Romanian. **Tap to Start Headphone Audio** unlocks mobile playback. Lines play in that language, in order, with speed from 0.9× to 1.25×, an **AI Voice ON / Captions only** toggle, and replay.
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

## Neural AI Voice

Copy `.env.example` to `.env`.

- `OPENAI_API_KEY` — glossary-aware translation with `gpt-4o-mini`, speech with `gpt-4o-mini-tts`, and transcription from the microphone, audio interface, or Zoom device you select.
- `ELEVENLABS_API_KEY` — optional multilingual voice (`eleven_flash_v2_5` by default, or `eleven_multilingual_v2`). Set `VOICE_PROVIDER=elevenlabs` to prefer it when both keys exist. Set `ELEVENLABS_VOICE_ID` or the server uses the first voice on the account.

Restart the server. With a key, the badge in the header switches from **Free Live AI Voice** to **Neural AI Voice**.

## Free Live AI Voice

With no keys, Vital Voice still translates arbitrary speech and speaks it:

- The host and the 1-on-1 interpreter use the browser speech recognizer (Chrome, Edge, or Safari). Words show on screen as they are heard. Typed lines and **Send Demo Phrase** do not need a microphone.
- Translation calls Google Translate, then MyMemory if Google is unreachable, and uses the built-in phrasebook only when the server has no network. Glossary terms such as Vital Health stay spelled as written.
- Listeners hear a free neural voice (Microsoft Edge neural TTS, with Google Translate speech if that fails), served as audio from the server. If both are unreachable, the phone uses `SpeechSynthesis`. Voices and recognition locales cover English (`en-US`), Hungarian (`hu-HU`), French (`fr-FR`), Spanish (`es-ES`), German (`de-DE`), and Romanian (`ro-RO`).

On iPhone, the hardware silent switch can mute browser speech. Neural audio plays through the normal audio element and is the reliable headphone path. The first tap is required either way. The badge reads **Browser Fallback** only after server speech synthesis has failed.

## Glossary

The editor starts with **Vital Health**, **VitalHealth Global**, **Vital Sense**, **Elite Pack**, and **Diamond**. Terms are stored in the browser and sent with the room. Neural translation replaces them with placeholders before the model sees the line, then restores the original spelling.

## Zoom

1. Start the session and choose **Show QR on stage**.
2. Share that window, or drop the join link in chat.
3. Everyone opens it on their phone and taps once.
4. With an OpenAI key, pick the Zoom or interface input in the host device list. That device is what gets transcribed.

## Tests

```bash
npm test
npm run typecheck
npm run build
```

Room creation, listener count, ordered broadcast, glossary protection, phrase segmentation, voice-activity cuts, the offline demo translation, and the neural path (with injected providers, no network) are covered.

Rooms live in memory for 12 hours on one process. Run a single instance for an event.

## Listener capacity

`scripts/loadtest.ts` opens one room and connects N headphone listeners spread across English, Hungarian, French, Spanish, German, and Romanian. Each listener follows the page: WebSocket join, then for every spoken line either plays the room clip or calls `POST /api/hear`, then downloads the audio. The host sends a line about every 4 seconds. The next line waits if the previous one is still being delivered.

Translation and voice for a line are done once per language, not once per listener. Listeners who picked the room language share the broadcast clip. Everyone else shares one `/api/hear` result per language. The local run stubs Google Translate and Edge TTS (`VITAL_VOICE_MOCK=1`) and counts those calls. It also keeps the server near the Render free-tier shape: 10% of one CPU core, and the run stops if RSS crosses 512 MB.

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
