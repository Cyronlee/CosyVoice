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

export interface InferZeroShotInput {
  modelDir: string;
  promptText: string;
  promptWav?: string | null;
  text: string;
}

export interface InferZeroShotResult {
  durationSeconds: number;
  inferSeconds: number;
  outputFiles: string[];
  outputPath: string;
  sampleRate: number;
  state: RuntimeState;
}

export type RuntimeResponse<T> =
  | { data: T; ok: true }
  | { error: RuntimeErrorShape; ok: false };

export interface RuntimeApi {
  chooseModelDir: () => Promise<RuntimeResponse<string | null>>;
  choosePromptWav: () => Promise<RuntimeResponse<string | null>>;
  getState: () => Promise<RuntimeResponse<RuntimeState>>;
  inferZeroShot: (
    input: InferZeroShotInput,
  ) => Promise<RuntimeResponse<InferZeroShotResult>>;
  ping: () => Promise<RuntimeResponse<PingResult>>;
  showItemInFolder: (targetPath: string) => Promise<RuntimeResponse<null>>;
}
