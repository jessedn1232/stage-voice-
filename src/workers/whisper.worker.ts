import { env, LogLevel, pipeline, type AutomaticSpeechRecognitionPipeline, type ProgressInfo } from "@huggingface/transformers";
import { WHISPER_MODEL_ID, normalizeWhisperText, whisperLoadError, whisperProgressLabel, type WhisperWorkerOut } from "@shared/tabAudio";

const scope = self as unknown as {
  onmessage: ((event: MessageEvent) => void) | null;
  postMessage: (data: WhisperWorkerOut) => void;
};

env.allowLocalModels = false;
env.logLevel = LogLevel.ERROR;
if (env.backends.onnx.wasm) env.backends.onnx.wasm.numThreads = 1;

let transcriber: AutomaticSpeechRecognitionPipeline | null = null;
let loading: Promise<void> | null = null;
let announced = false;

function post(data: WhisperWorkerOut) {
  scope.postMessage(data);
}

function loadModel(): Promise<void> {
  if (transcriber) return Promise.resolve();
  if (!loading) {
    loading = pipeline("automatic-speech-recognition", WHISPER_MODEL_ID, {
      dtype: "q8",
      device: "wasm",
      progress_callback: (info: ProgressInfo) => {
        if (info.status !== "progress_total") return;
        const label = whisperProgressLabel(info.status, info.progress);
        if (label) post({ type: "progress", detail: label });
      },
    })
      .then((ready) => {
        transcriber = ready;
      })
      .catch((error: unknown) => {
        loading = null;
        const raw = error instanceof Error ? error.message : "Could not download the speech model.";
        throw new Error(whisperLoadError(raw));
      });
  }
  return loading;
}

scope.onmessage = (event: MessageEvent) => {
  const data = event.data as { type?: string; id?: number; audio?: Float32Array; language?: string };
  if (data.type === "load") {
    void loadModel()
      .then(() => {
        if (announced) return;
        announced = true;
        post({ type: "ready" });
      })
      .catch((error: unknown) => {
        post({ type: "error", message: error instanceof Error ? error.message : whisperLoadError("") });
      });
    return;
  }
  if (data.type !== "transcribe" || typeof data.id !== "number" || !data.audio) return;
  const id = data.id;
  const audio = data.audio;
  const language = data.language || "english";
  void loadModel()
    .then(async () => {
      if (!transcriber) throw new Error(whisperLoadError(""));
      const result = await transcriber(audio, {
        language,
        task: "transcribe",
        return_timestamps: false,
      });
      post({ type: "result", id, text: normalizeWhisperText(result.text ?? "") });
    })
    .catch((error: unknown) => {
      const message = error instanceof Error ? error.message : "Transcription failed.";
      post({ type: "error", id, message });
    });
};
