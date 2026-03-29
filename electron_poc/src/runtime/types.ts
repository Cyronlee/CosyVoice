export interface RuntimeErrorShape {
  code: string;
  message: string;
  details?: Record<string, unknown>;
}

export interface RuntimeBundleState {
  available: boolean;
  directory: string;
  name: string | null;
  path: string | null;
  source: 'development' | 'packaged';
}

export interface RuntimePathsState {
  defaultPromptWav: string | null;
  logPath: string;
  outputDir: string;
  runtimeRoot: string | null;
  userDataDir: string;
}

export interface RuntimeWorkerState {
  modelDir: string | null;
  pid: number | null;
  running: boolean;
}

export interface RuntimeState {
  appVersion: string;
  bundle: RuntimeBundleState;
  isPackaged: boolean;
  lastError: RuntimeErrorShape | null;
  lastOutputPath: string | null;
  paths: RuntimePathsState;
  repoRoot: string | null;
  worker: RuntimeWorkerState;
}

export interface PingResult {
  pong: boolean;
  state: RuntimeState;
}

export type AudioFileKind = 'prompt' | 'source';

export type InferenceMode = 'cross_lingual' | 'instruct2' | 'vc' | 'zero_shot';

interface BaseInferenceInput {
  modelDir: string;
  mode: InferenceMode;
  promptWav?: string | null;
}

export interface ZeroShotInferenceInput extends BaseInferenceInput {
  mode: 'zero_shot';
  promptText: string;
  text: string;
}

export interface CrossLingualInferenceInput extends BaseInferenceInput {
  mode: 'cross_lingual';
  text: string;
}

export interface Instruct2InferenceInput extends BaseInferenceInput {
  instructText: string;
  mode: 'instruct2';
  text: string;
}

export interface VoiceConversionInferenceInput extends BaseInferenceInput {
  mode: 'vc';
  sourceWav: string;
}

export type InferenceInput =
  | CrossLingualInferenceInput
  | Instruct2InferenceInput
  | VoiceConversionInferenceInput
  | ZeroShotInferenceInput;

export interface InferenceResult {
  durationSeconds: number;
  inferSeconds: number;
  mode: InferenceMode;
  outputFiles: string[];
  outputPath: string;
  sampleRate: number;
  state: RuntimeState;
}

export type RuntimeResponse<T> =
  | { data: T; ok: true }
  | { error: RuntimeErrorShape; ok: false };

export interface RuntimeApi {
  chooseAudioFile: (
    kind: AudioFileKind,
  ) => Promise<RuntimeResponse<string | null>>;
  chooseModelDir: () => Promise<RuntimeResponse<string | null>>;
  getState: () => Promise<RuntimeResponse<RuntimeState>>;
  ping: () => Promise<RuntimeResponse<PingResult>>;
  runInference: (
    input: InferenceInput,
  ) => Promise<RuntimeResponse<InferenceResult>>;
  showItemInFolder: (targetPath: string) => Promise<RuntimeResponse<null>>;
}
