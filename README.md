# StageVoice

Live-event voice translation for an English-speaking presenter and a headphone-wearing audience, plus a one-phone interpreter for a face-to-face conversation.

English → Hungarian is the default pair. Spanish, French, German, and Romanian are in the same selectors, and any pair can be flipped.

## Modes

- **Live Event Host** — one click creates a room code, a join link, and a QR code. **Show QR on stage** fills the screen for a projector or a Zoom share. Speech is segmented phrase by phrase. Listeners get the translation together.
- **Join with Headphones** — open `/listen/<roomCode>` on a phone. **Tap to Start Headphone Audio** unlocks mobile playback. Lines play in order, with speed from 0.9× to 1.25×, an **AI Voice ON / Captions only** toggle, and replay.
- **1-on-1 Interpreter** — tap the amber mic, read the translation on a large card, flip direction, and optionally hear it. Same glossary and voice pipeline as the room.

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

Restart the server. The badge in the header switches from **Browser Fallback** to **Neural AI Voice**.

## Browser Fallback

With no keys, the app still runs:

- The host uses the browser speech recognizer (Chrome, Edge, or Safari). The level meter follows the selected input. Typed lines and **Send Demo Phrase** do not need a microphone.
- Translation uses a built-in phrasebook, including the Vital Health demo line and short event phrases, in every supported language. Free speech returns a clear message asking for `OPENAI_API_KEY`.
- Listeners hear `SpeechSynthesis` in the target language (`hu-HU` and the others), one line at a time.

On iPhone, the hardware silent switch can mute browser speech. Neural audio plays through the normal audio element and is the reliable headphone path. The first tap is required either way.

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
