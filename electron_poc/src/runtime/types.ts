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
  family: 'CosyVoice3' | null;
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

export interface ListSpeakersResult {
  count: number;
  speakers: string[];
  state: RuntimeState;
}

export type AudioFileKind = 'prompt' | 'source';

export type RuntimeLogSource = 'command' | 'runtime' | 'worker';

export interface RuntimeLogEntry {
  message: string;
  source: RuntimeLogSource;
  stream: 'event' | 'stderr' | 'stdout';
  timestamp: string;
}

export type InferenceMode =
  | 'cross_lingual'
  | 'instruct'
  | 'instruct2'
  | 'sft'
  | 'vc'
  | 'zero_shot';

interface BaseInferenceInput {
  modelDir: string;
  mode: InferenceMode;
  speed: number;
  stream: boolean;
  textFrontend: boolean;
}

export interface SftInferenceInput extends BaseInferenceInput {
  mode: 'sft';
  spkId: string;
  text: string;
}

export interface ZeroShotInferenceInput extends BaseInferenceInput {
  mode: 'zero_shot';
  promptText: string;
  promptWav?: string | null;
  registerZeroShotSpk?: string | null;
  text: string;
  zeroShotSpkId?: string | null;
}

export interface CrossLingualInferenceInput extends BaseInferenceInput {
  mode: 'cross_lingual';
  promptWav?: string | null;
  text: string;
  zeroShotSpkId?: string | null;
}

export interface InstructInferenceInput extends BaseInferenceInput {
  mode: 'instruct';
  promptText: string;
  spkId: string;
  text: string;
}

export interface Instruct2InferenceInput extends BaseInferenceInput {
  mode: 'instruct2';
  promptText: string;
  promptWav?: string | null;
  text: string;
  zeroShotSpkId?: string | null;
}

export interface VoiceConversionInferenceInput extends BaseInferenceInput {
  mode: 'vc';
  promptWav?: string | null;
  sourceWav: string;
}

export type InferenceInput =
  | CrossLingualInferenceInput
  | InstructInferenceInput
  | Instruct2InferenceInput
  | SftInferenceInput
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
  listSpeakers: (modelDir: string) => Promise<RuntimeResponse<ListSpeakersResult>>;
  onRuntimeLog: (listener: (entry: RuntimeLogEntry) => void) => () => void;
  ping: () => Promise<RuntimeResponse<PingResult>>;
  runInference: (
    input: InferenceInput,
  ) => Promise<RuntimeResponse<InferenceResult>>;
  showItemInFolder: (targetPath: string) => Promise<RuntimeResponse<null>>;
}
