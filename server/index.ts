import { createApp, listen } from "./app";
import { loadEnvFile } from "./env";

loadEnvFile();

const { server } = createApp();
const port = Number(process.env.PORT || 8787);

listen(server, port)
  .then(() => {
    const engines = process.env.OPENAI_API_KEY?.trim()
      ? "Neural AI Voice"
      : process.env.ELEVENLABS_API_KEY?.trim()
        ? "Neural AI Voice"
        : "Browser Fallback";
    console.log(`StageVoice listening on http://127.0.0.1:${port} (${engines})`);
  })
  .catch((error: unknown) => {
    console.error(error);
    process.exit(1);
  });
