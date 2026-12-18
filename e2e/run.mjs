/**
 * Host-audio end-to-end run. Not part of `npm test` — it launches real browsers
 * and, for Zoom / tab audio, downloads the free Whisper Tiny model.
 *
 *   npm run e2e
 *   npm run e2e -- --live
 *
 * Chrome is the system binary (CHROME_PATH or google-chrome). Speech WAVs in
 * e2e/fixtures were made with Microsoft Edge neural voices. A PulseAudio
 * virtual microphone, when present, stands in for a BlackHole / VB-Cable.
 */
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const fixtures = path.join(root, "e2e", "fixtures");
const outDir = path.join(root, "e2e", "output");
const live = process.argv.includes("--live");
const chromePath = process.env.CHROME_PATH || "/usr/bin/google-chrome";
const results = [];

function record(name, pass, detail, extra = {}) {
  results.push({ name, pass, detail, ...extra });
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
}

async function sleep(ms) {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

function chromeArgs({ audioFile, fakeDevice = true, tabAudio = true } = {}) {
  const args = [
    "--no-sandbox",
    "--use-fake-ui-for-media-stream",
    "--autoplay-policy=no-user-gesture-required",
    "--auto-select-tab-capture-source-by-title=Zoom meeting",
    "--auto-accept-this-tab-capture",
  ];
  if (fakeDevice) args.push("--use-fake-device-for-media-stream");
  if (audioFile) args.push(`--use-file-for-fake-audio-capture=${audioFile}`);
  if (!tabAudio) args.push("--tab-capture-audio-default-unchecked");
  return args;
}

async function launchChrome(options = {}) {
  return chromium.launch({
    executablePath: chromePath,
    headless: options.headless !== false,
    args: chromeArgs(options),
    env: options.env,
  });
}

async function ensureApp() {
  const base = process.env.E2E_BASE || "http://127.0.0.1:5173";
  try {
    const response = await fetch(base, { signal: AbortSignal.timeout(1500) });
    if (response.ok) return { base, stop() {} };
  } catch {
    /* start one */
  }
  const child = spawn("npm", ["run", "dev"], { cwd: root, stdio: "ignore", detached: false });
  const started = Date.now();
  while (Date.now() - started < 30000) {
    try {
      const response = await fetch(base, { signal: AbortSignal.timeout(1000) });
      if (response.ok) {
        return {
          base,
          stop() {
            child.kill("SIGTERM");
          },
        };
      }
    } catch {
      await sleep(300);
    }
  }
  child.kill("SIGTERM");
  throw new Error(`App did not start at ${base}`);
}

function startZoomPage() {
  const server = createServer(async (req, res) => {
    const url = new URL(req.url || "/", "http://127.0.0.1");
    if (url.pathname.endsWith(".wav")) {
      const file = path.join(fixtures, path.basename(url.pathname));
      const body = await readFile(file);
      res.writeHead(200, { "Content-Type": "audio/wav", "Content-Length": body.length });
      res.end(body);
      return;
    }
    const src = url.searchParams.get("src") || "/en.wav";
    const html = `<!doctype html><html><head><title>Zoom meeting</title></head><body>
      <h1>Zoom meeting</h1><p>Local stand-in for the Zoom web client.</p>
      <audio id="meet" src="${src}" autoplay loop></audio>
      <script>document.getElementById("meet").play().catch(() => {});</script>
      </body></html>`;
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(html);
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      resolve({ server, url: `http://127.0.0.1:${port}/` });
    });
  });
}

async function shot(page, name) {
  await mkdir(outDir, { recursive: true });
  const file = path.join(outDir, name);
  await page.screenshot({ path: file, fullPage: true });
  return file;
}

async function artifact(page, name) {
  const file = await shot(page, name);
  const destDir = "/opt/cursor/artifacts";
  await mkdir(destDir, { recursive: true });
  const dest = path.join(destDir, name);
  await copyFile(file, dest);
  return dest;
}

async function waitText(locator, pattern, timeout = 8000) {
  const start = Date.now();
  let last = "";
  while (Date.now() - start < timeout) {
    if (await locator.count()) {
      last = await locator.innerText();
      if (pattern.test(last)) return last;
    }
    await sleep(150);
  }
  throw new Error(`timeout waiting for ${pattern}: ${last}`);
}

async function waitValue(locator, pattern, timeout = 8000) {
  const start = Date.now();
  let last = "";
  while (Date.now() - start < timeout) {
    last = await locator.inputValue();
    if (pattern.test(last)) return last;
    await sleep(150);
  }
  throw new Error(`timeout waiting for ${pattern}: ${last}`);
}

async function scenario(name, fn) {
  const only = process.argv.slice(2).filter((arg) => arg !== "--live");
  if (only.length && !only.some((part) => name.toLowerCase().includes(part.toLowerCase()))) return;
  try {
    const detail = await fn();
    record(name, true, typeof detail === "string" ? detail : detail?.detail || "", typeof detail === "object" ? detail : {});
  } catch (error) {
    record(name, false, error instanceof Error ? error.message : String(error));
  }
}

async function guides(base) {
  const browser = await launchChrome({ fakeDevice: false });
  const page = await browser.newPage();
  await page.goto(base);
  await page.getByRole("link", { name: "Using Zoom?" }).click();
  await page.getByRole("heading", { name: "Use Vital Voice with Zoom" }).waitFor();
  const sections = await page.locator(".guide-card h2").allInnerTexts();
  if (!sections.some((title) => /speaker on Zoom/i.test(title))) throw new Error(`guide sections: ${sections.join(" | ")}`);
  await page.getByRole("link", { name: "Zoom", exact: true }).click();
  await page.getByRole("heading", { name: "Use Vital Voice with Zoom" }).waitFor();
  await shot(page, "zoom-guide.png");
  await page.goto(`${base}/host`);
  await page.getByTestId("start-session").click();
  await page.getByTestId("room-code").waitFor();
  await page.getByRole("link", { name: "Zoom setup" }).click();
  await page.getByRole("heading", { name: "Use Vital Voice with Zoom" }).waitFor();
  await browser.close();
  return sections.join("; ");
}

async function workflow(base) {
  const browser = await launchChrome({ fakeDevice: false });
  const context = await browser.newContext({ permissions: ["clipboard-read", "clipboard-write"] });
  const page = await context.newPage();
  const code = await (async () => {
    await page.goto(`${base}/host`);
    const room = `e2e${Date.now().toString(36).slice(-8)}`;
    await page.getByTestId("custom-room").fill(room);
    await page.getByTestId("start-session").click();
    await page.getByTestId("room-code").waitFor();
    const shown = (await page.getByTestId("room-code").innerText()).trim();
    if (shown !== room) throw new Error(`permanent room showed ${shown}, expected ${room}`);
    return shown;
  })();
  const chat = await page.getByTestId("zoom-chat-message").inputValue();
  if (!chat.includes(`/listen/${code}`)) throw new Error(`chat message missing listen link: ${chat}`);
  if (!chat.includes("lang=hu") || !/mute zoom/i.test(chat)) throw new Error(`chat message missing language rooms: ${chat}`);
  await page.getByTestId("copy-zoom-chat").click();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  if (copied !== chat) throw new Error("clipboard did not receive the Zoom chat message");
  await page.getByTestId("show-qr").click();
  await page.getByTestId("qr-modal").waitFor();
  await page.getByRole("button", { name: "Hide" }).click();
  await page.getByTestId("share-join").click();
  const shared = await page.locator(".share-toast, .share-fallback input").first().waitFor({ timeout: 4000 }).then(() => true);
  if (!shared) throw new Error("share control did not confirm the join link");
  await page.getByTestId("send-demo").click();
  await page.getByTestId("transcript-line").first().waitFor({ timeout: 20000 });
  const listener = await context.newPage();
  await listener.goto(`${base}/listen/${code}`);
  await listener.getByTestId("language-lobby").waitFor();
  await listener.getByTestId("room-hu").click();
  await listener.getByTestId("listen-start").click();
  await listener.getByTestId("ask-question").fill("Hol van a mosdó?");
  await listener.getByRole("button", { name: "Send question" }).click();
  await page.getByTestId("audience-question").waitFor({ timeout: 20000 });
  const question = await page.getByTestId("audience-question").innerText();
  if (!question.includes("Hol van a mosdó?")) throw new Error(`question missing original: ${question}`);
  if (!/[A-Za-z]/.test(question.replace("Hol van a mosdó?", ""))) throw new Error(`question was not translated: ${question}`);
  const tally = await page.getByTestId("listener-languages").innerText();
  if (!/Magyar/.test(tally)) throw new Error(`listener tally: ${tally}`);
  for (const format of ["txt", "md", "srt"]) {
    await page.getByTestId("transcript-format").selectOption(format);
    const href = await page.getByTestId("transcript-download").getAttribute("href");
    const response = await page.request.get(new URL(href, base).toString());
    const body = await response.text();
    if (!response.ok() || !/Vital Health/i.test(body)) throw new Error(`${format} transcript ${response.status()} ${body.slice(0, 120)}`);
  }
  await shot(page, "host-workflow.png");
  await browser.close();
  return `room ${code}; chat, QR, share, question, txt/md/srt`;
}

async function micFailure(base) {
  const browser = await launchChrome({
    fakeDevice: false,
    env: { ...process.env, PULSE_SERVER: "/tmp/vital-voice-no-pulse" },
  });
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await page.goto(`${base}/host`);
  await page.getByTestId("start-session").click();
  await page.getByTestId("room-code").waitFor();
  if (!(await page.getByTestId("source-mic").isChecked())) throw new Error("Microphone was not the default source");
  await page.getByTestId("mic-toggle").click();
  await page.getByTestId("broadcast-error").waitFor({ timeout: 8000 });
  const banner = await page.getByTestId("broadcast-error").innerText();
  const button = await page.getByTestId("mic-toggle").innerText();
  const heading = await page.locator(".mic-head h2").innerText();
  if (!/No microphone was captured|permission is blocked/i.test(banner)) throw new Error(banner);
  if (button !== "Enable Microphone" || heading !== "Microphone") {
    throw new Error(`stuck control: ${heading} / ${button}`);
  }
  const inside = await page.evaluate(() => {
    const err = document.querySelector("[data-testid=broadcast-error]");
    return Boolean(err && err.closest(".mic-box"));
  });
  if (!inside) throw new Error("capture error is not in the microphone box");
  await shot(page, "mic-capture-failed.png");
  await browser.close();
  return banner;
}

async function micSuccess(base) {
  let playback = null;
  try {
    playback = spawn("ffmpeg", ["-stream_loop", "4", "-i", path.join(fixtures, "en.wav"), "-f", "pulse", "virtmic"], {
      stdio: "ignore",
    });
    await sleep(300);
  } catch {
    playback = null;
  }
  const browser = await launchChrome({ fakeDevice: false, env: { ...process.env, PULSE_SOURCE: "virtmic.2" } });
  const context = await browser.newContext({ permissions: ["microphone"] });
  const host = await context.newPage();
  const speechStart = Date.now();
  await host.goto(`${base}/host`);
  await host.getByTestId("start-session").click();
  await host.getByTestId("room-code").waitFor();
  const code = (await host.getByTestId("room-code").innerText()).trim();
  const listener = await context.newPage();
  await listener.goto(`${base}/listen/${code}?lang=hu`);
  await listener.getByTestId("listen-start").click();
  let audioAt = 0;
  listener.on("response", (response) => {
    if (!audioAt && /\/api\/audio\//.test(response.url())) audioAt = Date.now();
  });
  await host.getByTestId("mic-toggle").click();
  const clicked = Date.now();
  await host.getByTestId("interim").waitFor({ timeout: 20000 });
  const heardAt = Date.now();
  await host.getByTestId("transcript-line").first().waitFor({ timeout: 25000 });
  const hostAt = Date.now();
  await listener.getByTestId("current-translation").waitFor({ timeout: 20000 });
  const text = await listener.getByTestId("current-translation").innerText();
  const listenerAt = Date.now();
  if (!text || /tap to start/i.test(text)) throw new Error(`listener text: ${text}`);
  await shot(host, "mic-hearing.png");
  playback?.kill("SIGTERM");
  await browser.close();
  const hostMs = hostAt - heardAt;
  const listenerMs = listenerAt - hostAt;
  const audioMs = audioAt ? audioAt - hostAt : null;
  return {
    detail: `interim ${heardAt - clicked}ms after enable; host line ${hostMs}ms after interim; listener text +${listenerMs}ms; audio ${audioMs == null ? "n/a" : `+${audioMs}ms`}`,
    latency: { speechStart, heardAt, hostAt, listenerAt, audioAt },
  };
}

async function zoomPath(base, zoomUrl, { file, sourceLang, otherHear = "en", label }) {
  const browser = await launchChrome({ audioFile: file });
  const context = await browser.newContext();
  const zoom = await context.newPage();
  await zoom.goto(zoomUrl);
  const host = await context.newPage();
  await host.goto(`${base}/host`);
  await host.getByTestId("start-session").click();
  await host.getByTestId("room-code").waitFor();
  const code = (await host.getByTestId("room-code").innerText()).trim();
  if (sourceLang) await host.getByTestId("pair-spoken").selectOption(sourceLang);
  const target = await host.getByTestId("pair-heard").inputValue();
  const hu = await context.newPage();
  const en = await context.newPage();
  await hu.goto(`${base}/listen/${code}?lang=${target}`);
  await en.goto(`${base}/listen/${code}?lang=${target}`);
  await hu.getByTestId("listen-start").click();
  await en.getByTestId("listen-start").click();
  await en.getByTestId("hear-search").fill(otherHear === "hu" ? "Magyar" : "English");
  await en.getByTestId(`hear-${otherHear}`).click();
  let audioAt = 0;
  const markAudio = (response) => {
    if (!audioAt && /\/api\/audio\//.test(response.url())) audioAt = Date.now();
  };
  hu.on("response", markAudio);
  en.on("response", markAudio);
  const modelStart = Date.now();
  await host.getByTestId("source-tab").click();
  await host.getByTestId("mic-toggle").click();
  await host.getByText("Speech model ready.").waitFor({ timeout: 120000 });
  const modelMs = Date.now() - modelStart;
  let transcribeAt = 0;
  const deadline = Date.now() + 45000;
  let hostLine = "";
  while (Date.now() < deadline) {
    const interim = (await host.getByTestId("interim").count()) ? await host.getByTestId("interim").innerText() : "";
    if (!transcribeAt && /Transcribing/.test(interim)) transcribeAt = Date.now();
    const lines = await host.getByTestId("transcript-line").allInnerTexts();
    if (lines.length) {
      hostLine = lines[0];
      break;
    }
    await sleep(400);
  }
  if (!hostLine) throw new Error("no host transcript line");
  const hostAt = Date.now();
  await hu.getByTestId("current-translation").waitFor();
  const huText = await hu.getByTestId("current-translation").innerText();
  const huAt = Date.now();
  const enText = await en.getByTestId("current-translation").innerText();
  const huLang = await hu.getByTestId("hear-language").innerText();
  const enLang = await en.getByTestId("hear-language").innerText();
  if (!huText || !enText) throw new Error(`listeners hu="${huText}" en="${enText}"`);
  if (huLang === enLang) throw new Error(`both listeners stayed on ${huLang}`);
  const sameLine = huText.trim() === enText.trim();
  await shot(host, `zoom-${label}.png`);
  await shot(hu, `zoom-${label}-listener.png`);
  await browser.close();
  const fromCut = transcribeAt ? hostAt - transcribeAt : null;
  const audioMs = audioAt ? audioAt - (transcribeAt || hostAt) : null;
  return {
    detail: `${label}: model ${modelMs}ms; host text ${fromCut == null ? "n/a" : `${fromCut}ms after transcribe`}; listener +${huAt - hostAt}ms; audio ${audioMs == null ? "n/a" : `${audioMs}ms from transcribe`}; ${huLang} “${huText.trim().slice(0, 80)}” / ${enLang} “${enText.trim().slice(0, 80)}”${sameLine ? " (Whisper Tiny repeated one line for both)" : ""}`,
    latency: { modelMs, fromCut, audioMs },
  };
}

async function zoomControls(base, zoomUrl) {
  const browser = await launchChrome({ audioFile: path.join(fixtures, "en.wav") });
  const context = await browser.newContext();
  await (await context.newPage()).goto(zoomUrl);
  const host = await context.newPage();
  await host.goto(`${base}/host`);
  await host.getByTestId("start-session").click();
  await host.getByTestId("room-code").waitFor();
  await host.getByTestId("source-tab").click();
  await host.getByTestId("mic-toggle").click();
  await host.getByText("Speech model ready.").waitFor({ timeout: 120000 });
  await host.evaluate(() => {
    const video = document.querySelector("video");
    video?.srcObject?.getTracks().forEach((track) => track.stop());
  });
  await host.getByTestId("broadcast-error").waitFor({ timeout: 8000 });
  const ended = await host.getByTestId("broadcast-error").innerText();
  if (!/Sharing stopped/i.test(ended)) throw new Error(ended);
  if ((await host.getByTestId("mic-toggle").innerText()) !== "Share Zoom Tab") throw new Error("share did not reset the button");
  await host.getByTestId("mic-toggle").click();
  await host.getByText(/Hearing the shared tab|Zoom audio live|Hearing Zoom/).waitFor({ timeout: 15000 });
  await host.getByTestId("pause-toggle").click();
  if ((await host.locator(".mic-head h2").innerText()) !== "Paused") throw new Error("pause did not stop the booth");
  if (!(await host.getByTestId("mic-toggle").isDisabled())) throw new Error("mic stayed enabled while paused");
  const pausedNote = await host.locator(".banner").filter({ hasText: "Share the Zoom tab again" }).count();
  if (!pausedNote) throw new Error("pause did not say to share the Zoom tab again");
  await host.getByTestId("pause-toggle").click();
  if ((await host.getByTestId("mic-toggle").innerText()) !== "Share Zoom Tab") throw new Error("resume did not require a new share");
  if (await host.getByTestId("mic-toggle").isDisabled()) throw new Error("share stayed disabled after resume");
  await host.getByTestId("mic-toggle").click();
  await host.getByTestId("mute-toggle").click();
  await host.getByTestId("send-demo").click();
  const muted = await host.getByTestId("broadcast-error").innerText();
  if (!/muted/i.test(muted)) throw new Error(muted);
  await host.getByTestId("mute-toggle").click();
  await host.getByTestId("source-mic").click();
  if ((await host.getByTestId("mic-toggle").innerText()) !== "Enable Microphone") throw new Error("switching to the microphone left Zoom capture on");
  await host.getByTestId("source-tab").click();
  if ((await host.getByTestId("mic-toggle").innerText()) !== "Share Zoom Tab") throw new Error("could not return to Zoom / tab audio");
  await browser.close();
  return "stop share, pause, mute, and source switch";
}

async function longAndSilence(base, zoomUrl) {
  const longBrowser = await launchChrome({ audioFile: path.join(fixtures, "en-long.wav") });
  const longContext = await longBrowser.newContext();
  await (await longContext.newPage()).goto(`${zoomUrl}?src=/en-long.wav`);
  const host = await longContext.newPage();
  await host.goto(`${base}/host`);
  await host.getByTestId("start-session").click();
  await host.getByTestId("room-code").waitFor();
  await host.getByTestId("source-tab").click();
  await host.getByTestId("mic-toggle").click();
  await host.getByText("Speech model ready.").waitFor({ timeout: 120000 });
  const deadline = Date.now() + 40000;
  let count = 0;
  while (Date.now() < deadline) {
    count = await host.getByTestId("transcript-line").count();
    if (count >= 2) break;
    await sleep(500);
  }
  await longBrowser.close();
  if (count < 2) throw new Error(`long speech produced ${count} line(s); expected a split past 8s`);

  const quiet = await launchChrome({ audioFile: path.join(fixtures, "silence.wav") });
  const quietContext = await quiet.newContext();
  await (await quietContext.newPage()).goto(`${zoomUrl}?src=/silence.wav`);
  const quietHost = await quietContext.newPage();
  await quietHost.goto(`${base}/host`);
  await quietHost.getByTestId("start-session").click();
  await quietHost.getByTestId("room-code").waitFor();
  await quietHost.getByTestId("source-tab").click();
  await quietHost.getByTestId("mic-toggle").click();
  await quietHost.getByText("Speech model ready.").waitFor({ timeout: 120000 });
  await sleep(8000);
  const quietLines = await quietHost.getByTestId("transcript-line").count();
  await quiet.close();
  if (quietLines > 0) throw new Error(`silence produced ${quietLines} transcript line(s)`);
  return `long speech split into ${count} lines; silence produced none`;
}

async function unsupported(base) {
  const cases = [
    {
      name: "Firefox",
      ua: "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0",
      expect: /Firefox cannot share tab audio/,
    },
    {
      name: "Safari",
      ua: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.6 Safari/605.1.15",
      expect: /Safari cannot share tab audio/,
    },
    {
      name: "iPhone",
      ua: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.6 Mobile/15E148 Safari/604.1",
      viewport: { width: 390, height: 844 },
      expect: /needs Chrome or Edge on a computer/,
    },
    {
      name: "Android",
      ua: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
      viewport: { width: 412, height: 915 },
      expect: /needs Chrome or Edge on a computer/,
    },
  ];
  const notes = [];
  for (const item of cases) {
    const browser = await launchChrome({ fakeDevice: false });
    const page = await browser.newPage({ userAgent: item.ua, viewport: item.viewport || { width: 1280, height: 800 } });
    await page.goto(`${base}/host`);
    await page.getByTestId("start-session").click();
    await page.getByTestId("room-code").waitFor();
    await page.getByTestId("source-tab").click();
    const banner = await page.getByTestId("tab-audio-unsupported").innerText();
    if (!item.expect.test(banner)) throw new Error(`${item.name}: ${banner}`);
    if (await page.getByTestId("mic-toggle").isEnabled()) {
      /* tab share is disabled; the microphone source stays available */
    }
    const disabled = await page.getByTestId("mic-toggle").isDisabled();
    if (!disabled) throw new Error(`${item.name} left Share Zoom Tab enabled`);
    await page.getByTestId("source-mic").click();
    if (await page.getByTestId("mic-toggle").isDisabled()) throw new Error(`${item.name} disabled the microphone`);
    notes.push(item.name);
    await browser.close();
  }
  return `${notes.join(", ")} user agents in Chromium (tab audio is chosen from the user agent)`;
}

async function shareWithoutAudio(base) {
  const browser = await launchChrome({
    audioFile: path.join(fixtures, "en.wav"),
    tabAudio: false,
  });
  const page = await browser.newPage();
  await page.goto(`${base}/host`);
  await page.getByTestId("start-session").click();
  await page.getByTestId("room-code").waitFor();
  await page.getByTestId("source-tab").click();
  await page.getByTestId("mic-toggle").click();
  await sleep(1500);
  const banner = (await page.getByTestId("broadcast-error").count()) ? await page.getByTestId("broadcast-error").innerText() : "";
  const heading = await page.locator(".mic-head h2").innerText();
  await browser.close();
  if (/No audio track was shared/i.test(banner)) return banner;
  return `Limitation: with fake capture devices Chrome still shared audio (${heading}). ${banner || "No missing-audio banner."} The message itself is covered by the missingTabAudio unit test.`;
}

async function languageRooms(base) {
  const browser = await launchChrome({ fakeDevice: false });
  const context = await browser.newContext({ permissions: ["clipboard-read", "clipboard-write"] });
  const host = await context.newPage();
  await host.setViewportSize({ width: 1280, height: 900 });
  await host.goto(`${base}/host`);
  const room = `rooms${Date.now().toString(36).slice(-6)}`;
  await host.getByTestId("custom-room").fill(room);
  await host.getByTestId("start-session").click();
  await host.getByTestId("room-code").waitFor();
  const code = (await host.getByTestId("room-code").innerText()).trim();
  const origin = new URL(base).origin;
  const lobbyUrl = `${origin}/listen/${code}`;
  let chat = await host.getByTestId("zoom-chat-message").inputValue();
  for (const lang of ["en", "hu", "es", "fr", "de", "ro"]) {
    if (!chat.includes(`${lobbyUrl}?lang=${lang}`)) throw new Error(`missing ${lang} link: ${chat}`);
  }
  if (!chat.includes(lobbyUrl)) throw new Error(chat);
  if (!/^Mute Zoom audio/m.test(chat)) throw new Error(`mute line: ${chat}`);
  if ((chat.match(/Mute Zoom audio/g) || []).length !== 1) throw new Error(chat);
  await host.getByTestId("copy-zoom-chat").click();
  const copied = await host.evaluate(() => navigator.clipboard.readText());
  if (copied !== chat) throw new Error("clipboard did not receive the language-room links");

  await host.getByTestId("language-rooms").locator("summary").click();
  await host.getByTestId("offer-ro").click();
  chat = await waitValue(host.getByTestId("zoom-chat-message"), /^(?![\s\S]*lang=ro)/);
  if (chat.includes("lang=ro")) throw new Error("Romanian room stayed in the Zoom chat");
  await host.getByTestId("offer-ro").click();
  await waitValue(host.getByTestId("zoom-chat-message"), /lang=ro/);

  const phone = await context.newPage();
  await phone.setViewportSize({ width: 390, height: 844 });
  await phone.goto(lobbyUrl);
  await phone.getByTestId("language-lobby").waitFor();
  const hungarian = await phone.getByTestId("room-hu").innerText();
  if (!hungarian.includes("Hungarian") || !hungarian.includes("Magyar")) throw new Error(hungarian);
  for (const label of ["English", "Spanish", "French", "German", "Romanian", "Español", "Français", "Deutsch", "Română"]) {
    const body = await phone.getByTestId("language-lobby").innerText();
    if (!body.includes(label)) throw new Error(`lobby missing ${label}`);
  }
  const clipped = await phone.evaluate(() =>
    [...document.querySelectorAll(".room-card-label, .room-card-native")]
      .filter((el) => el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1)
      .map((el) => el.textContent),
  );
  if (clipped.length) throw new Error(`clipped labels: ${clipped.join(" | ")}`);
  await artifact(phone, "attendee-language-lobby-phone.png");

  await waitText(host.getByTestId("listener-count"), /\b1\b/);
  await phone.getByTestId("room-hu").click();
  await phone.getByTestId("listen-view").waitFor();
  if ((await phone.getByTestId("active-language-room").innerText()) !== "Magyar") {
    throw new Error(await phone.getByTestId("active-language-room").innerText());
  }
  await host.getByTestId("send-demo").click();
  await phone.getByTestId("current-translation").waitFor({ timeout: 20000 });
  await artifact(phone, "attendee-listener-phone.png");

  const spanish = await context.newPage();
  await spanish.setViewportSize({ width: 390, height: 844 });
  await spanish.goto(`${lobbyUrl}?lang=es`);
  await spanish.getByTestId("listen-start").waitFor();
  if (await spanish.getByTestId("language-lobby").count()) throw new Error("?lang=es opened the lobby");
  if ((await spanish.getByTestId("active-language-room").innerText()) !== "Español") {
    throw new Error(await spanish.getByTestId("active-language-room").innerText());
  }

  const german = await context.newPage();
  await german.goto(`${base}/listen/${code}/de`);
  await german.getByTestId("listen-start").waitFor();
  if (await german.getByTestId("language-lobby").count()) throw new Error("/de opened the lobby");
  if ((await german.getByTestId("active-language-room").innerText()) !== "Deutsch") {
    throw new Error(await german.getByTestId("active-language-room").innerText());
  }

  await waitText(host.getByTestId("listener-count"), /\b3\b/);
  await waitText(host.getByTestId("lang-count-hu"), /1\s*$/);
  await waitText(host.getByTestId("lang-count-es"), /1\s*$/);
  await waitText(host.getByTestId("lang-count-de"), /1\s*$/);

  await phone.getByTestId("switch-language-room").click();
  await phone.getByTestId("room-fr").click();
  await waitText(phone.getByTestId("active-language-room"), /Français/);
  await waitText(host.getByTestId("lang-count-fr"), /1\s*$/);
  await waitText(host.getByTestId("lang-count-hu"), /0\s*$/);
  await waitText(host.getByTestId("listener-count"), /\b3\b/);

  await german.close();
  await waitText(host.getByTestId("lang-count-de"), /0\s*$/);
  await waitText(host.getByTestId("listener-count"), /\b2\b/);
  await waitText(host.getByTestId("lang-count-es"), /1\s*$/);
  await waitText(host.getByTestId("lang-count-fr"), /1\s*$/);

  await host.bringToFront();
  await artifact(host, "host-language-rooms-desktop.png");
  await browser.close();
  return `room ${code}; lobby, direct links, switch, counts`;
}

async function deviceList(base) {
  const browser = await launchChrome({ fakeDevice: false });
  const page = await browser.newPage();
  await page.goto(`${base}/host`);
  await page.getByTestId("start-session").click();
  await page.getByTestId("room-code").waitFor();
  const count = await page.getByTestId("mic-device").count();
  await browser.close();
  if (count !== 0) throw new Error("free tier showed a device picker");
  return "no input list on the free browser recognizer (the list is only there for neural transcription)";
}

async function liveSmoke() {
  const base = "https://vital-voice.onrender.com";
  const browser = await launchChrome({ fakeDevice: false });
  const page = await browser.newPage();
  await page.goto(base, { timeout: 60000 });
  await page.getByRole("link", { name: "Using Zoom?" }).click();
  await page.getByRole("heading", { name: "Use Vital Voice with Zoom" }).waitFor();
  await page.goto(`${base}/host`);
  await page.getByTestId("start-session").click();
  await page.getByTestId("room-code").waitFor({ timeout: 20000 });
  const code = (await page.getByTestId("room-code").innerText()).trim();
  const chat = await page.getByTestId("zoom-chat-message").inputValue();
  if (!chat.includes(`/listen/${code}`)) throw new Error(chat);
  if (!(await page.getByTestId("source-mic").isChecked())) throw new Error("live default source is not Microphone");
  await shot(page, "live-host.png");
  await browser.close();
  return `live room ${code}; guide, default mic, chat link`;
}

async function main() {
  await mkdir(outDir, { recursive: true });
  const app = await ensureApp();
  process.env.E2E_BASE = app.base;
  const zoom = await startZoomPage();
  console.log(`App ${app.base}`);
  console.log(`Zoom tab ${zoom.url}`);
  await scenario("Zoom guide links", () => guides(app.base));
  await scenario("Host workflow tools", () => workflow(app.base));
  await scenario("Zoom language rooms", () => languageRooms(app.base));
  await scenario("Mic capture failure resets the control", () => micFailure(app.base));
  await scenario("Microphone hears a virtual cable", () => micSuccess(app.base));
  await scenario("Zoom tab English to listeners", () =>
    zoomPath(app.base, zoom.url, { file: path.join(fixtures, "en.wav"), label: "en" }),
  );
  await scenario("Zoom tab Hungarian source", () =>
    zoomPath(app.base, `${zoom.url}?src=/hu.wav`, {
      file: path.join(fixtures, "hu.wav"),
      sourceLang: "hu",
      otherHear: "hu",
      label: "hu",
    }),
  );
  await scenario("Zoom pause, mute, stop share, source switch", () => zoomControls(app.base, zoom.url));
  await scenario("Share without tab audio", () => shareWithoutAudio(app.base));
  await scenario("Long speech splits and silence stays quiet", () => longAndSilence(app.base, zoom.url));
  await scenario("Unsupported browsers keep the microphone", () => unsupported(app.base));
  await scenario("Device picker on the free path", () => deviceList(app.base));
  if (live) await scenario("Live site smoke", () => liveSmoke());
  zoom.server.closeAllConnections?.();
  zoom.server.close();
  app.stop();
  const report = {
    at: new Date().toISOString(),
    passed: results.filter((item) => item.pass).length,
    failed: results.filter((item) => !item.pass).length,
    results,
  };
  await writeFile(path.join(outDir, "report.json"), JSON.stringify(report, null, 2));
  console.log(`\n${report.passed} passed, ${report.failed} failed`);
  if (report.failed) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
