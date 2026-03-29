import { app, dialog, shell } from 'electron';
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { createWriteStream, existsSync, readdirSync, statSync, type WriteStream } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import readline from 'node:readline';

import type {
  AudioFileKind,
  InferenceInput,
  InferenceResult,
  PingResult,
  RuntimeBundleState,
  RuntimeErrorShape,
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
  private currentModelDir: string | null = null;

  private lastError: RuntimeErrorShape | null = null;

  private lastOutputPath: string | null = null;

  private logStream: WriteStream | null = null;

  private nextRequestId = 0;

  private pendingRequests = new Map<string, PendingRequest>();

  private workerProcess: ChildProcessWithoutNullStreams | null = null;

  private workerReader: readline.Interface | null = null;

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

  async runInference(input: InferenceInput): Promise<InferenceResult> {
    const normalizedModelDir = this.normalizeRequiredPath(
      input.modelDir,
      'MODEL_DIR_REQUIRED',
      'Model directory is required before inference.',
    );
    await this.ensureWorkerStarted(normalizedModelDir);
    await this.ensureModelLoaded(normalizedModelDir);

    const runtimeRoot = await this.ensureRuntimeUnpacked();
    const outputPath = await this.allocateOutputPath();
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

  private async allocateOutputPath(): Promise<string> {
    const outputDir = this.buildPaths(this.inspectBundle()).outputDir;
    await fs.mkdir(outputDir, { recursive: true });
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    return path.join(outputDir, `infer-zero-shot-${timestamp}.wav`);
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

    await this.sendWorkerRequest('load_model', { model_dir: modelDir }, 1_800_000);
    this.currentModelDir = modelDir;
  }

  private buildInferenceRequest(
    input: InferenceInput,
    runtimeRoot: string,
    outputPath: string,
  ): { method: string; params: Record<string, unknown> } {
    const promptWav = this.resolvePromptWavPath(runtimeRoot, input.promptWav);

    switch (input.mode) {
      case 'zero_shot':
        return {
          method: 'infer_zero_shot',
          params: {
            output_path: outputPath,
            prompt_text: input.promptText,
            prompt_wav: promptWav,
            text: input.text,
          },
        };
      case 'cross_lingual':
        return {
          method: 'infer_cross_lingual',
          params: {
            output_path: outputPath,
            prompt_wav: promptWav,
            text: input.text,
          },
        };
      case 'instruct2':
        return {
          method: 'infer_instruct2',
          params: {
            instruct_text: input.instructText,
            output_path: outputPath,
            prompt_wav: promptWav,
            text: input.text,
          },
        };
      case 'vc':
        return {
          method: 'infer_vc',
          params: {
            output_path: outputPath,
            prompt_wav: promptWav,
            source_wav: this.normalizeRequiredPath(
              input.sourceWav,
              'SOURCE_WAV_REQUIRED',
              'Source WAV is required for voice conversion.',
            ),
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
      return paths.runtimeRoot;
    }

    const tempRoot = `${paths.runtimeRoot}.tmp`;
    await fs.mkdir(path.dirname(paths.runtimeRoot), { recursive: true });
    await fs.rm(tempRoot, { force: true, recursive: true });
    await fs.mkdir(tempRoot, { recursive: true });

    try {
      await runCommand('tar', ['-xzf', bundle.path, '-C', tempRoot, '--strip-components=1'], {
        timeoutMs: 10 * 60 * 1000,
      });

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
      await runCommand('tar', ['-xzf', envArchive, '-C', envDir], {
        timeoutMs: 10 * 60 * 1000,
      });

      const pythonExecutable = path.join(envDir, 'bin', 'python');
      const condaUnpack = path.join(envDir, 'bin', 'conda-unpack');
      if (!existsSync(pythonExecutable)) {
        throw createRuntimeError(
          'PYTHON_EXECUTABLE_NOT_FOUND',
          'Python executable was not found inside the extracted environment.',
          { pythonExecutable },
        );
      }
      if (!existsSync(condaUnpack)) {
        throw createRuntimeError(
          'CONDA_UNPACK_NOT_FOUND',
          'conda-unpack was not found inside the extracted environment.',
          { condaUnpack },
        );
      }
      await runCommand(pythonExecutable, [condaUnpack], {
        timeoutMs: 10 * 60 * 1000,
      });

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
    } catch (error) {
      await fs.rm(tempRoot, { force: true, recursive: true });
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
    this.logStream.write(`\n[${new Date().toISOString()}] starting worker\n`);

    const args = modelDir ? ['--model-dir', modelDir] : [];
    const workerProcess = spawn(runWorker, args, {
      stdio: 'pipe',
    });

    workerProcess.stderr.on('data', (chunk: Buffer | string) => {
      this.logStream?.write(chunk);
    });

    workerProcess.on('error', (error) => {
      const serialized = serializeRuntimeError(error);
      this.lastError = serialized;
      this.rejectPendingRequests(serialized.message);
    });

    workerProcess.on('exit', (code, signal) => {
      const message = `Worker exited (${code ?? 'null'}) ${signal ?? 'no-signal'}`;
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
        this.handleWorkerResponse(response);
      } catch (error) {
        const serialized = serializeRuntimeError(error);
        this.lastError = serialized;
      }
    });

    this.workerProcess = workerProcess;
    this.workerReader = workerReader;
    this.currentModelDir = modelDir ?? null;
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

  private resolvePromptWavPath(runtimeRoot: string, overridePath?: string | null): string {
    const promptWav = overridePath?.trim()
      ? path.resolve(overridePath)
      : this.resolveDefaultPromptWav(this.inspectBundle(), runtimeRoot);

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
    this.currentModelDir = null;
  }

  private async writeWrapperScripts(runtimeRoot: string): Promise<void> {
    const binDir = path.join(runtimeRoot, 'bin');
    await fs.mkdir(binDir, { recursive: true });

    const wrappers: Record<string, string> = {
      healthcheck: `#!/usr/bin/env bash
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "\${BASH_SOURCE[0]}")" && pwd)"
RUNTIME_ROOT="$(cd "\${SCRIPT_DIR}/.." && pwd)"
exec "\${RUNTIME_ROOT}/env/bin/python" "\${RUNTIME_ROOT}/repo/desktop_runtime/healthcheck_runtime.py" --python "\${RUNTIME_ROOT}/env/bin/python" --repo-root "\${RUNTIME_ROOT}/repo" "$@"
`,
      run_once: `#!/usr/bin/env bash
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "\${BASH_SOURCE[0]}")" && pwd)"
RUNTIME_ROOT="$(cd "\${SCRIPT_DIR}/.." && pwd)"
exec "\${RUNTIME_ROOT}/env/bin/python" "\${RUNTIME_ROOT}/repo/desktop_runtime/run_once.py" "$@"
`,
      run_worker: `#!/usr/bin/env bash
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "\${BASH_SOURCE[0]}")" && pwd)"
RUNTIME_ROOT="$(cd "\${SCRIPT_DIR}/.." && pwd)"
exec "\${RUNTIME_ROOT}/env/bin/python" "\${RUNTIME_ROOT}/repo/desktop_runtime/run_worker.py" "$@"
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

async function runCommand(
  command: string,
  args: string[],
  options: { cwd?: string; timeoutMs?: number } = {},
): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: options.cwd,
      stdio: 'pipe',
    });

    const stdout: string[] = [];
    const stderr: string[] = [];

    child.stdout.on('data', (chunk: Buffer | string) => {
      stdout.push(chunk.toString());
    });
    child.stderr.on('data', (chunk: Buffer | string) => {
      stderr.push(chunk.toString());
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
