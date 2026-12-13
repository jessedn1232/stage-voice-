import { enginesFromEnv } from "../shared/engines";
import { createApp, listen } from "./app";
import { loadEnvFile } from "./env";

loadEnvFile();

const { server } = createApp();
const port = Number(process.env.PORT || 8787);

listen(server, port)
  .then(() => {
    const engines = enginesFromEnv(process.env);
    console.log(`Vital Voice listening on http://0.0.0.0:${port} (${engines.voiceLabel})`);
  })
  .catch((error: unknown) => {
    console.error(error);
    process.exit(1);
  });
