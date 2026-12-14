# Vital Voice

Live-event voice translation for an English-speaking presenter and a headphone-wearing audience, plus a one-phone interpreter for a face-to-face conversation.

English → Hungarian is the default pair. Sixteen languages sit in the same selectors — French, Spanish, German, Romanian, Italian, Brazilian Portuguese, Polish, Ukrainian, Mandarin, Russian, Japanese, Korean, Arabic, and Vietnamese — any pair can be flipped, and each listener can choose the language they hear. Arabic captions run right to left.

## Modes

- **Live Event Host** — one click creates a room code, a join link, and a QR code. **Show QR on stage** fills the screen for a projector or a Zoom share. Speech is segmented phrase by phrase. Listeners get the translation together.
- **Join with Headphones** — open `/listen/<roomCode>` on a phone. Search the language list and pick a female or male voice. **Tap to Start Headphone Audio** unlocks mobile playback. Lines play in that language, in order, with speed from 0.9× to 1.25×, an **AI Voice ON / Captions only** toggle, and replay. Listeners can ask a question and download the transcript.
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

Rooms, transcripts, and audience questions live in memory for 12 hours on one process. They disappear when the room ends or the process restarts. Run a single instance for an event. The host can pause the broadcast, mute the microphone, and see how many listeners are on each language.
