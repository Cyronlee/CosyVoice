import { app, BrowserWindow, dialog, shell } from 'electron';
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import {
  createWriteStream,
  existsSync,
  readdirSync,
  statSync,
  type Dirent,
  type WriteStream,
} from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import readline from 'node:readline';

import type {
  AudioFileKind,
  InferenceInput,
  InferenceMode,
  InferenceResult,
  ListSpeakersResult,
  PingResult,
  RuntimeBundleState,
  RuntimeErrorShape,
  RuntimeLogEntry,
  RuntimePathsState,
  RuntimeState,
} from './types';

const READY_FILE_NAME = '.runtime-ready.json';
const WORKSPACE_DEFAULT_PROMPT_WAV =
  '/Users/siyuan.li/Workspace/github/CosyVoice/asset/zero_shot_prompt.wav';

interface RuntimeIpcError extends Error {
  code: string;
  details?: Record<string, unknown>;
}

interface PendingRequest {
  method: string;
  reject: (reason?: unknown) => void;
  resolve: (value: unknown) => void;
  timeout: NodeJS.Timeout;
}

interface WorkerResponse {
  error?: {
    message?: string;
    traceback?: string;
    type?: string;
  };
  id?: string | null;
  ok?: boolean;
  result?: unknown;
}

export class RuntimeManager {
  private boundWindow: BrowserWindow | null = null;

  private currentModelDir: string | null = null;

  private currentModelFamily: 'CosyVoice3' | null = null;

  private lastError: RuntimeErrorShape | null = null;

  private lastOutputPath: string | null = null;

  private logStream: WriteStream | null = null;

  private nextRequestId = 0;

  private pendingRequests = new Map<string, PendingRequest>();

  private workerProcess: ChildProcessWithoutNullStreams | null = null;

  private workerReader: readline.Interface | null = null;

  attachWindow(window: BrowserWindow): void {
    this.boundWindow = window;
    window.on('closed', () => {
      if (this.boundWindow === window) {
        this.boundWindow = null;
      }
    });
  }

  async getState(): Promise<RuntimeState> {
    const repoRoot = this.resolveRepoRoot();
    const bundle = this.inspectBundle();
    return {
      appVersion: app.getVersion(),
      bundle,
      isPackaged: app.isPackaged,
      lastError: this.lastError,
      lastOutputPath: this.lastOutputPath,
      paths: this.buildPaths(bundle),
      repoRoot,
      worker: {
        family: this.currentModelFamily,
        modelDir: this.currentModelDir,
        pid: this.workerProcess?.pid ?? null,
        running: this.workerProcess !== null && this.workerProcess.exitCode === null,
      },
    };
  }

  async chooseModelDir(): Promise<string | null> {
    const result = await dialog.showOpenDialog({
      buttonLabel: 'Select model directory',
      properties: ['openDirectory'],
      title: 'Choose CosyVoice model directory',
    });
    if (result.canceled || result.filePaths.length === 0) {
      return null;
    }
    return result.filePaths[0];
  }

  async chooseAudioFile(kind: AudioFileKind): Promise<string | null> {
    const result = await dialog.showOpenDialog({
      buttonLabel: kind === 'source' ? 'Select source wav' : 'Select prompt wav',
      filters: [{ extensions: ['wav'], name: 'WAV Audio' }],
      properties: ['openFile'],
      title: kind === 'source' ? 'Choose source wav' : 'Choose prompt wav override',
    });
    if (result.canceled || result.filePaths.length === 0) {
      return null;
    }
    return result.filePaths[0];
  }

  async ping(): Promise<PingResult> {
    await this.ensureWorkerStarted();
    const response = (await this.sendWorkerRequest('ping', {})) as {
      pong?: boolean;
    };
    return {
      pong: Boolean(response?.pong),
      state: await this.getState(),
    };
  }

  async listSpeakers(modelDir: string): Promise<ListSpeakersResult> {
    const normalizedModelDir = this.normalizeRequiredPath(
      modelDir,
      'MODEL_DIR_REQUIRED',
      'Model directory is required before listing speakers.',
    );
    await this.ensureWorkerStarted(normalizedModelDir);
    await this.ensureModelLoaded(normalizedModelDir);
    const response = (await this.sendWorkerRequest('list_speakers', {})) as {
      count: number;
      speakers: string[];
    };
    return {
      count: response.count,
      speakers: response.speakers,
      state: await this.getState(),
    };
  }

  async runInference(input: InferenceInput): Promise<InferenceResult> {
    const normalizedModelDir = this.normalizeRequiredPath(
      input.modelDir,
      'MODEL_DIR_REQUIRED',
      'Model directory is required before inference.',
    );
    await this.ensureWorkerStarted(normalizedModelDir);
    await this.ensureModelLoaded(normalizedModelDir);

    const runtimeRoot = await this.ensureRuntimeUnpacked();
    const outputPath = await this.allocateOutputPath(input.mode);
    const request = this.buildInferenceRequest(input, runtimeRoot, outputPath);
    const response = (await this.sendWorkerRequest(request.method, request.params, 1_800_000)) as {
      duration_seconds: number;
      infer_seconds: number;
      output_files: string[];
      output_path: string;
      sample_rate: number;
    };

    this.lastOutputPath = response.output_path;
    return {
      durationSeconds: response.duration_seconds,
      inferSeconds: response.infer_seconds,
      mode: input.mode,
      outputFiles: response.output_files,
      outputPath: response.output_path,
      sampleRate: response.sample_rate,
      state: await this.getState(),
    };
  }

  async showItemInFolder(targetPath: string): Promise<void> {
    const normalizedPath = this.normalizeRequiredPath(
      targetPath,
      'TARGET_PATH_REQUIRED',
      'Output path is required.',
    );
    shell.showItemInFolder(normalizedPath);
  }

  async dispose(): Promise<void> {
    if (this.workerProcess) {
      try {
        await this.sendWorkerRequest('shutdown', {}, 5_000);
      } catch (_error) {
        this.workerProcess.kill('SIGTERM');
      }
    }
    this.teardownWorker();
    this.logStream?.end();
    this.logStream = null;
  }

  private allocateRequestId(method: string): string {
    this.nextRequestId += 1;
    return `${method}-${Date.now()}-${this.nextRequestId}`;
  }

  private async allocateOutputPath(mode: InferenceMode): Promise<string> {
    const outputDir = this.buildPaths(this.inspectBundle()).outputDir;
    await fs.mkdir(outputDir, { recursive: true });
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    return path.join(outputDir, `infer-${mode}-${timestamp}.wav`);
  }

  private buildPaths(bundle: RuntimeBundleState): RuntimePathsState {
    const userDataDir = app.getPath('userData');
    const runtimeRoot = bundle.available && bundle.name
      ? path.join(userDataDir, 'cosyvoice-runtime', stripArchiveExtension(bundle.name))
      : null;

    return {
      defaultPromptWav: this.resolveDefaultPromptWav(bundle, runtimeRoot),
      logPath: path.join(userDataDir, 'logs', 'cosyvoice-runtime-worker.log'),
      outputDir: path.join(userDataDir, 'outputs'),
      runtimeRoot,
      userDataDir,
    };
  }

  private inspectBundle(): RuntimeBundleState {
    const source: RuntimeBundleState['source'] = app.isPackaged ? 'packaged' : 'development';
    const directory = app.isPackaged
      ? path.join(process.resourcesPath, 'cosyvoice-runtime')
      : path.join(this.resolveRepoRootOrThrow(), 'desktop_runtime', 'dist');

    if (!existsSync(directory)) {
      return {
        available: false,
        directory,
        name: null,
        path: null,
        source,
      };
    }

    const bundleName = findLatestBundleName(directory);
    if (!bundleName) {
      return {
        available: false,
        directory,
        name: null,
        path: null,
        source,
      };
    }

    return {
      available: true,
      directory,
      name: bundleName,
      path: path.join(directory, bundleName),
      source,
    };
  }

  private normalizeRequiredPath(
    value: string | null | undefined,
    code: string,
    message: string,
  ): string {
    const normalizedValue = value?.trim();
    if (!normalizedValue) {
      throw createRuntimeError(code, message);
    }
    return path.resolve(normalizedValue);
  }

  private async ensureModelLoaded(modelDir: string): Promise<void> {
    if (this.currentModelDir === modelDir) {
      return;
    }

    if (!this.workerProcess) {
      await this.ensureWorkerStarted(modelDir);
      return;
    }

    const response = (await this.sendWorkerRequest('load_model', { model_dir: modelDir }, 1_800_000)) as {
      family?: 'CosyVoice3';
    };
    this.currentModelDir = modelDir;
    this.currentModelFamily = response.family ?? 'CosyVoice3';
  }

  private buildInferenceRequest(
    input: InferenceInput,
    runtimeRoot: string,
    outputPath: string,
  ): { method: string; params: Record<string, unknown> } {
    switch (input.mode) {
      case 'sft':
        return {
          method: 'infer_sft',
          params: {
            output_path: outputPath,
            spk_id: input.spkId,
            speed: input.speed,
            stream: input.stream,
            text: input.text,
            text_frontend: input.textFrontend,
          },
        };
      case 'zero_shot':
        return {
          method: 'infer_zero_shot',
          params: {
            output_path: outputPath,
            prompt_text: input.promptText,
            prompt_wav: this.resolvePromptWavPath(
              runtimeRoot,
              input.promptWav,
              Boolean(input.registerZeroShotSpk || !input.zeroShotSpkId),
            ),
            register_zero_shot_spk: input.registerZeroShotSpk ?? '',
            speed: input.speed,
            stream: input.stream,
            text: input.text,
            text_frontend: input.textFrontend,
            zero_shot_spk_id: input.zeroShotSpkId ?? '',
          },
        };
      case 'cross_lingual':
        return {
          method: 'infer_cross_lingual',
          params: {
            output_path: outputPath,
            prompt_wav: this.resolvePromptWavPath(runtimeRoot, input.promptWav, true),
            speed: input.speed,
            stream: input.stream,
            text: input.text,
            text_frontend: input.textFrontend,
            zero_shot_spk_id: input.zeroShotSpkId ?? '',
          },
        };
      case 'instruct':
        return {
          method: 'infer_instruct',
          params: {
            instruct_text: input.promptText,
            output_path: outputPath,
            spk_id: input.spkId,
            speed: input.speed,
            stream: input.stream,
            text: input.text,
            text_frontend: input.textFrontend,
          },
        };
      case 'instruct2':
        return {
          method: 'infer_instruct2',
          params: {
            instruct_text: input.promptText,
            output_path: outputPath,
            prompt_wav: this.resolvePromptWavPath(runtimeRoot, input.promptWav, true),
            speed: input.speed,
            stream: input.stream,
            text: input.text,
            text_frontend: input.textFrontend,
            zero_shot_spk_id: input.zeroShotSpkId ?? '',
          },
        };
      case 'vc':
        return {
          method: 'infer_vc',
          params: {
            output_path: outputPath,
            prompt_wav: this.resolvePromptWavPath(runtimeRoot, input.promptWav, true),
            speed: input.speed,
            source_wav: this.normalizeRequiredPath(
              input.sourceWav,
              'SOURCE_WAV_REQUIRED',
              'Source WAV is required for voice conversion.',
            ),
            stream: input.stream,
          },
        };
      default:
        return assertNever(input);
    }
  }

  private async ensureRuntimeUnpacked(): Promise<string> {
    const bundle = this.inspectBundle();
    if (!bundle.available || !bundle.path || !bundle.name) {
      throw createRuntimeError(
        'RUNTIME_BUNDLE_NOT_FOUND',
        'Runtime bundle was not found. Run ./desktop_runtime/pack_runtime.sh first.',
        {
          bundleDirectory: bundle.directory,
          expectedPattern: 'cosyvoice-desktop-runtime-*.tar.gz',
        },
      );
    }

    const paths = this.buildPaths(bundle);
    if (!paths.runtimeRoot) {
      throw createRuntimeError(
        'RUNTIME_ROOT_UNAVAILABLE',
        'Runtime root path could not be determined.',
      );
    }

    const readyFile = path.join(paths.runtimeRoot, READY_FILE_NAME);
    if (existsSync(readyFile)) {
      this.emitLog('runtime', `Using unpacked runtime: ${paths.runtimeRoot}`);
      return paths.runtimeRoot;
    }

    this.emitLog('runtime', `Unpacking runtime bundle: ${bundle.path}`);
    const tempRoot = `${paths.runtimeRoot}.tmp`;
    await fs.mkdir(path.dirname(paths.runtimeRoot), { recursive: true });
    await fs.rm(tempRoot, { force: true, recursive: true });
    await fs.mkdir(tempRoot, { recursive: true });

    try {
      await runCommand(
        'tar',
        ['-xzf', bundle.path, '-C', tempRoot, '--strip-components=1'],
        {
          logger: (stream, message) => this.emitLog('command', message, stream),
          timeoutMs: 10 * 60 * 1000,
        },
      );

      const envArchive = path.join(tempRoot, 'conda-env.tar.gz');
      if (!existsSync(envArchive)) {
        throw createRuntimeError(
          'ENV_ARCHIVE_NOT_FOUND',
          'Extracted runtime bundle is missing conda-env.tar.gz.',
          { envArchive },
        );
      }

      const envDir = path.join(tempRoot, 'env');
      await fs.mkdir(envDir, { recursive: true });
      await runCommand(
        'tar',
        ['-xzf', envArchive, '-C', envDir],
        {
          logger: (stream, message) => this.emitLog('command', message, stream),
          timeoutMs: 10 * 60 * 1000,
        },
      );

      const binDir = path.join(envDir, 'bin');
      const pythonExecutable = resolvePreferredExecutable(binDir, [
        'python',
        'python3',
      ], /^python3\.\d+$/);
      const condaUnpack = resolvePreferredExecutable(binDir, ['conda-unpack']);
      if (!existsSync(pythonExecutable)) {
        throw createRuntimeError(
          'PYTHON_EXECUTABLE_NOT_FOUND',
          'Python executable was not found inside the extracted environment.',
          {
            binDir,
            binEntries: safeListDirectory(binDir),
            pythonExecutable,
          },
        );
      }
      if (!existsSync(condaUnpack)) {
        throw createRuntimeError(
          'CONDA_UNPACK_NOT_FOUND',
          'conda-unpack was not found inside the extracted environment.',
          {
            binDir,
            binEntries: safeListDirectory(binDir),
            condaUnpack,
          },
        );
      }
      await runCommand(
        pythonExecutable,
        [condaUnpack],
        {
          logger: (stream, message) => this.emitLog('command', message, stream),
          timeoutMs: 10 * 60 * 1000,
        },
      );

      await this.writeWrapperScripts(tempRoot);
      await fs.writeFile(
        path.join(tempRoot, READY_FILE_NAME),
        JSON.stringify(
          {
            bundlePath: bundle.path,
            bundleName: bundle.name,
            unpackedAt: new Date().toISOString(),
          },
          null,
          2,
        ),
        'utf-8',
      );

      await fs.rm(paths.runtimeRoot, { force: true, recursive: true });
      await fs.rename(tempRoot, paths.runtimeRoot);
      this.emitLog('runtime', `Runtime unpacked to: ${paths.runtimeRoot}`);
    } catch (error) {
      await fs.rm(tempRoot, { force: true, recursive: true });
      this.emitLog('runtime', `Runtime unpack failed: ${serializeRuntimeError(error).message}`, 'stderr');
      throw error;
    }

    return paths.runtimeRoot;
  }

  private async ensureWorkerStarted(modelDir?: string): Promise<void> {
    if (this.workerProcess && this.workerProcess.exitCode === null) {
      return;
    }

    const runtimeRoot = await this.ensureRuntimeUnpacked();
    const runWorker = path.join(runtimeRoot, 'bin', 'run_worker');
    if (!existsSync(runWorker)) {
      throw createRuntimeError(
        'RUN_WORKER_NOT_FOUND',
        'run_worker wrapper was not found after unpacking the runtime.',
        { runWorker },
      );
    }

    await fs.mkdir(path.dirname(this.buildPaths(this.inspectBundle()).logPath), {
      recursive: true,
    });
    this.logStream?.end();
    this.logStream = createWriteStream(this.buildPaths(this.inspectBundle()).logPath, {
      flags: 'a',
    });
    this.emitLog('runtime', 'Starting runtime worker');

    const args = modelDir ? ['--model-dir', modelDir] : [];
    const workerProcess = spawn(runWorker, args, {
      stdio: 'pipe',
    });

    workerProcess.stderr.on('data', (chunk: Buffer | string) => {
      this.emitLog('worker', chunk.toString(), 'stderr');
    });

    workerProcess.on('error', (error) => {
      const serialized = serializeRuntimeError(error);
      this.lastError = serialized;
      this.emitLog('runtime', `Worker error: ${serialized.message}`, 'stderr');
      this.rejectPendingRequests(serialized.message);
    });

    workerProcess.on('exit', (code, signal) => {
      const message = `Worker exited (${code ?? 'null'}) ${signal ?? 'no-signal'}`;
      this.emitLog('runtime', message, code === 0 ? 'event' : 'stderr');
      this.rejectPendingRequests(message);
      this.teardownWorker();
      this.lastError = {
        code: 'WORKER_EXITED',
        details: { code, signal },
        message,
      };
    });

    const workerReader = readline.createInterface({
      input: workerProcess.stdout,
    });

    workerReader.on('line', (line) => {
      if (!line.trim()) {
        return;
      }

      try {
        const response = JSON.parse(line) as WorkerResponse;
        this.emitLog('worker', line, 'stdout');
        this.handleWorkerResponse(response);
      } catch (error) {
        const serialized = serializeRuntimeError(error);
        this.lastError = serialized;
        this.emitLog('runtime', `Failed to parse worker response: ${serialized.message}`, 'stderr');
      }
    });

    this.workerProcess = workerProcess;
    this.workerReader = workerReader;
    this.currentModelDir = modelDir ?? null;
    this.currentModelFamily = modelDir ? 'CosyVoice3' : this.currentModelFamily;
  }

  private handleWorkerResponse(response: WorkerResponse): void {
    const requestId = response.id ?? null;
    if (!requestId) {
      if (this.pendingRequests.size === 1) {
        const [fallbackId] = this.pendingRequests.keys();
        this.settlePendingRequest(fallbackId, response);
      }
      return;
    }
    this.settlePendingRequest(requestId, response);
  }

  private rejectPendingRequests(message: string): void {
    for (const [requestId, request] of this.pendingRequests.entries()) {
      clearTimeout(request.timeout);
      request.reject(
        createRuntimeError(
          'WORKER_REQUEST_FAILED',
          `${request.method} failed because the worker stopped.`,
          { message, requestId },
        ),
      );
      this.pendingRequests.delete(requestId);
    }
  }

  private resolveRepoRoot(): string | null {
    if (app.isPackaged) {
      return null;
    }

    const candidate = path.resolve(app.getAppPath(), '..');
    return existsSync(path.join(candidate, 'desktop_runtime')) ? candidate : null;
  }

  private resolvePromptWavPath(
    runtimeRoot: string,
    overridePath: string | null | undefined,
    required: boolean,
  ): string {
    const promptWav = overridePath?.trim()
      ? path.resolve(overridePath)
      : this.resolveDefaultPromptWav(this.inspectBundle(), runtimeRoot);

    if (!promptWav && !required) {
      return '';
    }

    if (!promptWav || !existsSync(promptWav)) {
      throw createRuntimeError(
        'PROMPT_WAV_NOT_FOUND',
        'Prompt WAV was not found.',
        { promptWav },
      );
    }

    return promptWav;
  }

  private resolveDefaultPromptWav(
    bundle: RuntimeBundleState,
    runtimeRootOverride?: string | null,
  ): string | null {
    if (existsSync(WORKSPACE_DEFAULT_PROMPT_WAV)) {
      return WORKSPACE_DEFAULT_PROMPT_WAV;
    }

    const runtimeRoot = runtimeRootOverride ?? this.buildPaths(bundle).runtimeRoot;
    if (!runtimeRoot) {
      return null;
    }

    const bundledPrompt = path.join(runtimeRoot, 'repo', 'asset', 'zero_shot_prompt.wav');
    return existsSync(bundledPrompt) ? bundledPrompt : null;
  }

  private resolveRepoRootOrThrow(): string {
    const repoRoot = this.resolveRepoRoot();
    if (!repoRoot) {
      throw createRuntimeError(
        'REPO_ROOT_NOT_FOUND',
        'Development repo root could not be resolved.',
      );
    }
    return repoRoot;
  }

  private async sendWorkerRequest(
    method: string,
    params: Record<string, unknown>,
    timeoutMs = 30_000,
  ): Promise<unknown> {
    await this.ensureWorkerStarted();

    if (!this.workerProcess?.stdin) {
      throw createRuntimeError(
        'WORKER_STDIN_UNAVAILABLE',
        'Worker stdin is not available.',
      );
    }

    const requestId = this.allocateRequestId(method);
    const payload = JSON.stringify({
      id: requestId,
      method,
      params,
    });
    this.emitLog('runtime', `Sending worker request: ${payload}`);

    const response = await new Promise<unknown>((resolve, reject) => {
      const timeout = setTimeout(() => {
        this.pendingRequests.delete(requestId);
        reject(
          createRuntimeError(
            'WORKER_REQUEST_TIMEOUT',
            `${method} timed out waiting for a worker response.`,
            { requestId, timeoutMs },
          ),
        );
      }, timeoutMs);

      this.pendingRequests.set(requestId, {
        method,
        reject,
        resolve,
        timeout,
      });

      this.workerProcess?.stdin.write(`${payload}\n`, 'utf-8', (error) => {
        if (error) {
          clearTimeout(timeout);
          this.pendingRequests.delete(requestId);
          reject(error);
        }
      });
    });

    return response;
  }

  private settlePendingRequest(requestId: string, response: WorkerResponse): void {
    const pending = this.pendingRequests.get(requestId);
    if (!pending) {
      return;
    }

    clearTimeout(pending.timeout);
    this.pendingRequests.delete(requestId);

    if (response.ok) {
      pending.resolve(response.result);
      return;
    }

    pending.reject(
      createRuntimeError(
        'WORKER_REQUEST_FAILED',
        response.error?.message ?? `${pending.method} failed.`,
        {
          requestId,
          traceback: response.error?.traceback,
          type: response.error?.type,
        },
      ),
    );
  }

  private teardownWorker(): void {
    this.workerReader?.close();
    this.workerReader = null;
    this.workerProcess = null;
    this.currentModelFamily = null;
    this.currentModelDir = null;
  }

  private emitLog(
    source: RuntimeLogEntry['source'],
    message: string,
    stream: RuntimeLogEntry['stream'] = 'event',
  ): void {
    const trimmedMessage = message.trimEnd();
    if (!trimmedMessage) {
      return;
    }

    const entry: RuntimeLogEntry = {
      message: trimmedMessage,
      source,
      stream,
      timestamp: new Date().toISOString(),
    };

    const serialized = `[${entry.timestamp}] [${entry.source}/${entry.stream}] ${entry.message}\n`;
    this.logStream?.write(serialized);

    if (stream === 'stderr') {
      console.error(serialized.trimEnd());
    } else {
      console.log(serialized.trimEnd());
    }

    if (this.boundWindow && !this.boundWindow.isDestroyed()) {
      this.boundWindow.webContents.send('runtime:log', entry);
    }
  }

  private async writeWrapperScripts(runtimeRoot: string): Promise<void> {
    const binDir = path.join(runtimeRoot, 'bin');
    await fs.mkdir(binDir, { recursive: true });

    const wrappers: Record<string, string> = {
      healthcheck: `#!/usr/bin/env bash
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "\${BASH_SOURCE[0]}")" && pwd)"
RUNTIME_ROOT="$(cd "\${SCRIPT_DIR}/.." && pwd)"
resolve_python() {
  if [[ -x "\${RUNTIME_ROOT}/env/bin/python" ]]; then
    echo "\${RUNTIME_ROOT}/env/bin/python"
    return
  fi
  if [[ -x "\${RUNTIME_ROOT}/env/bin/python3" ]]; then
    echo "\${RUNTIME_ROOT}/env/bin/python3"
    return
  fi
  local candidate
  candidate="$(find "\${RUNTIME_ROOT}/env/bin" -maxdepth 1 -type f -name 'python3.*' | sort | head -n 1)"
  if [[ -n "\${candidate}" ]]; then
    echo "\${candidate}"
    return
  fi
  echo "No python executable found under \${RUNTIME_ROOT}/env/bin" >&2
  exit 1
}
PYTHON_EXECUTABLE="$(resolve_python)"
exec "\${PYTHON_EXECUTABLE}" "\${RUNTIME_ROOT}/repo/desktop_runtime/healthcheck_runtime.py" --python "\${PYTHON_EXECUTABLE}" --repo-root "\${RUNTIME_ROOT}/repo" "$@"
`,
      run_once: `#!/usr/bin/env bash
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "\${BASH_SOURCE[0]}")" && pwd)"
RUNTIME_ROOT="$(cd "\${SCRIPT_DIR}/.." && pwd)"
resolve_python() {
  if [[ -x "\${RUNTIME_ROOT}/env/bin/python" ]]; then
    echo "\${RUNTIME_ROOT}/env/bin/python"
    return
  fi
  if [[ -x "\${RUNTIME_ROOT}/env/bin/python3" ]]; then
    echo "\${RUNTIME_ROOT}/env/bin/python3"
    return
  fi
  local candidate
  candidate="$(find "\${RUNTIME_ROOT}/env/bin" -maxdepth 1 -type f -name 'python3.*' | sort | head -n 1)"
  if [[ -n "\${candidate}" ]]; then
    echo "\${candidate}"
    return
  fi
  echo "No python executable found under \${RUNTIME_ROOT}/env/bin" >&2
  exit 1
}
exec "$(resolve_python)" "\${RUNTIME_ROOT}/repo/desktop_runtime/run_once.py" "$@"
`,
      run_worker: `#!/usr/bin/env bash
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "\${BASH_SOURCE[0]}")" && pwd)"
RUNTIME_ROOT="$(cd "\${SCRIPT_DIR}/.." && pwd)"
resolve_python() {
  if [[ -x "\${RUNTIME_ROOT}/env/bin/python" ]]; then
    echo "\${RUNTIME_ROOT}/env/bin/python"
    return
  fi
  if [[ -x "\${RUNTIME_ROOT}/env/bin/python3" ]]; then
    echo "\${RUNTIME_ROOT}/env/bin/python3"
    return
  fi
  local candidate
  candidate="$(find "\${RUNTIME_ROOT}/env/bin" -maxdepth 1 -type f -name 'python3.*' | sort | head -n 1)"
  if [[ -n "\${candidate}" ]]; then
    echo "\${candidate}"
    return
  fi
  echo "No python executable found under \${RUNTIME_ROOT}/env/bin" >&2
  exit 1
}
exec "$(resolve_python)" "\${RUNTIME_ROOT}/repo/desktop_runtime/run_worker.py" "$@"
`,
    };

    for (const [name, contents] of Object.entries(wrappers)) {
      const targetPath = path.join(binDir, name);
      await fs.writeFile(targetPath, contents, 'utf-8');
      await fs.chmod(targetPath, 0o755);
    }
  }
}

function createRuntimeError(
  code: string,
  message: string,
  details?: Record<string, unknown>,
): RuntimeIpcError {
  const error = new Error(message) as RuntimeIpcError;
  error.code = code;
  error.details = details;
  return error;
}

function findLatestBundleName(directory: string): string | null {
  const candidates = readdirSync(directory)
    .filter((name) => name.endsWith('.tar.gz'))
    .map((name) => ({
      modifiedAt: statSync(path.join(directory, name)).mtimeMs,
      name,
    }))
    .sort((left, right) => right.modifiedAt - left.modifiedAt);

  return candidates.length > 0 ? candidates[0].name : null;
}

function resolvePreferredExecutable(
  directory: string,
  preferredNames: string[],
  fallbackPattern?: RegExp,
): string {
  for (const name of preferredNames) {
    const candidate = path.join(directory, name);
    if (existsSync(candidate)) {
      return candidate;
    }
  }

  if (!fallbackPattern || !existsSync(directory)) {
    return path.join(directory, preferredNames[0] ?? '');
  }

  const fallback = readdirSync(directory)
    .filter((entry) => fallbackPattern.test(entry))
    .sort()[0];

  return fallback ? path.join(directory, fallback) : path.join(directory, preferredNames[0] ?? '');
}

function safeListDirectory(directory: string): string[] {
  if (!existsSync(directory)) {
    return [];
  }

  return readdirSync(directory, { withFileTypes: true })
    .map((entry: Dirent) => {
      if (entry.isSymbolicLink()) {
        return `${entry.name}@`;
      }
      if (entry.isDirectory()) {
        return `${entry.name}/`;
      }
      return entry.name;
    })
    .sort();
}

async function runCommand(
  command: string,
  args: string[],
  options: {
    cwd?: string;
    logger?: (stream: RuntimeLogEntry['stream'], message: string) => void;
    timeoutMs?: number;
  } = {},
): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    options.logger?.('event', `Running command: ${command} ${args.join(' ')}`);
    const child = spawn(command, args, {
      cwd: options.cwd,
      stdio: 'pipe',
    });

    const stdout: string[] = [];
    const stderr: string[] = [];

    child.stdout.on('data', (chunk: Buffer | string) => {
      const text = chunk.toString();
      stdout.push(text);
      options.logger?.('stdout', text);
    });
    child.stderr.on('data', (chunk: Buffer | string) => {
      const text = chunk.toString();
      stderr.push(text);
      options.logger?.('stderr', text);
    });

    const timeout = options.timeoutMs
      ? setTimeout(() => {
          child.kill('SIGTERM');
          reject(
            createRuntimeError(
              'COMMAND_TIMEOUT',
              `${command} timed out.`,
              { args, timeoutMs: options.timeoutMs },
            ),
          );
        }, options.timeoutMs)
      : null;

    child.on('error', (error) => {
      if (timeout) {
        clearTimeout(timeout);
      }
      reject(error);
    });

    child.on('exit', (code) => {
      if (timeout) {
        clearTimeout(timeout);
      }
      if (code === 0) {
        options.logger?.('event', `Command completed: ${command}`);
        resolve();
        return;
      }

      reject(
        createRuntimeError(
          'COMMAND_FAILED',
          `${command} exited with code ${code}.`,
          {
            args,
            stderr: stderr.join('').trim(),
            stdout: stdout.join('').trim(),
          },
        ),
      );
    });
  });
}

function serializeRuntimeError(error: unknown): RuntimeErrorShape {
  if (typeof error === 'object' && error && 'code' in error && 'message' in error) {
    const runtimeError = error as RuntimeIpcError;
    return {
      code: runtimeError.code || 'RUNTIME_ERROR',
      details: runtimeError.details,
      message: runtimeError.message,
    };
  }

  if (error instanceof Error) {
    return {
      code: 'RUNTIME_ERROR',
      message: error.message,
    };
  }

  return {
    code: 'UNKNOWN_ERROR',
    message: String(error),
  };
}

function stripArchiveExtension(fileName: string): string {
  return fileName.replace(/\.tar\.gz$/i, '');
}

function assertNever(value: never): never {
  throw new Error(`Unhandled inference input: ${JSON.stringify(value)}`);
}

export { serializeRuntimeError };
