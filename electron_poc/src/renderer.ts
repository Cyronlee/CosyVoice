import './index.css';
import type {
  InferZeroShotInput,
  InferZeroShotResult,
  PingResult,
  RuntimeErrorShape,
  RuntimeResponse,
  RuntimeState,
} from './runtime/types';

const appRoot = document.querySelector('#app');

if (!appRoot) {
  throw new Error('App root was not found.');
}

appRoot.innerHTML = `
  <div class="shell">
    <header class="hero">
      <div>
        <p class="eyebrow">CosyVoice Desktop Runtime</p>
        <h1>Electron Forge Packaging PoC</h1>
        <p class="lead">
          Validate runtime bundle discovery, first-run unpacking, worker startup,
          stdio ping, and one-shot zero-shot inference.
        </p>
      </div>
      <div class="hero-card">
        <div class="metric">
          <span>Mode</span>
          <strong id="mode-badge">loading</strong>
        </div>
        <div class="metric">
          <span>Bundle</span>
          <strong id="bundle-badge">checking</strong>
        </div>
      </div>
    </header>

    <main class="grid">
      <section class="panel panel-form">
        <div class="panel-head">
          <h2>Inputs</h2>
          <button id="refresh-button" class="ghost">Refresh State</button>
        </div>

        <label class="field">
          <span>Model Directory</span>
          <div class="field-row">
            <input id="model-dir" type="text" placeholder="/path/to/Fun-CosyVoice3-0.5B-2512" />
            <button id="choose-model-button" class="ghost">Choose</button>
          </div>
        </label>

        <label class="field">
          <span>Prompt WAV Override</span>
          <div class="field-row">
            <input id="prompt-wav" type="text" placeholder="Use bundle default prompt wav" />
            <button id="choose-prompt-button" class="ghost">Choose</button>
            <button id="clear-prompt-button" class="ghost">Clear</button>
          </div>
        </label>

        <label class="field">
          <span>Inference Text</span>
          <textarea id="text-input" rows="4">你好，这是 Electron Forge 接入 CosyVoice runtime 的验证音频。</textarea>
        </label>

        <label class="field">
          <span>Prompt Text</span>
          <textarea id="prompt-text-input" rows="4">You are a helpful assistant.<|endofprompt|>希望你以后能够做的比我还好呦。</textarea>
        </label>

        <div class="actions">
          <button id="ping-button">Ping Worker</button>
          <button id="infer-button" class="primary">Infer Zero Shot</button>
          <button id="reveal-button" class="ghost">Reveal Output</button>
        </div>
      </section>

      <section class="panel">
        <div class="panel-head">
          <h2>Runtime State</h2>
        </div>
        <dl id="state-grid" class="state-grid"></dl>
      </section>

      <section class="panel">
        <div class="panel-head">
          <h2>Last Result</h2>
        </div>
        <pre id="result-output" class="output">No actions yet.</pre>
      </section>

      <section class="panel">
        <div class="panel-head">
          <h2>Activity</h2>
        </div>
        <pre id="activity-output" class="output">Waiting for runtime state...</pre>
      </section>
    </main>
  </div>
`;

const modeBadge = getElementById<HTMLElement>('mode-badge');
const bundleBadge = getElementById<HTMLElement>('bundle-badge');
const stateGrid = getElementById<HTMLElement>('state-grid');
const modelDirInput = getElementById<HTMLInputElement>('model-dir');
const promptWavInput = getElementById<HTMLInputElement>('prompt-wav');
const textInput = getElementById<HTMLTextAreaElement>('text-input');
const promptTextInput = getElementById<HTMLTextAreaElement>('prompt-text-input');
const resultOutput = getElementById<HTMLElement>('result-output');
const activityOutput = getElementById<HTMLElement>('activity-output');
const revealButton = getElementById<HTMLButtonElement>('reveal-button');

let lastInferResult: InferZeroShotResult | null = null;

bindButton('refresh-button', async () => {
  await refreshState();
  logActivity('State refreshed.');
});

bindButton('choose-model-button', async () => {
  const response = await window.cosyvoiceRuntime.chooseModelDir();
  const selectedPath = unwrapResponse(response);
  if (selectedPath) {
    modelDirInput.value = selectedPath;
    logActivity(`Model directory selected: ${selectedPath}`);
  }
});

bindButton('choose-prompt-button', async () => {
  const response = await window.cosyvoiceRuntime.choosePromptWav();
  const selectedPath = unwrapResponse(response);
  if (selectedPath) {
    promptWavInput.value = selectedPath;
    logActivity(`Prompt wav selected: ${selectedPath}`);
  }
});

bindButton('clear-prompt-button', async () => {
  promptWavInput.value = '';
  logActivity('Prompt wav override cleared. The bundle default will be used.');
});

bindButton('ping-button', async () => {
  logActivity('Sending ping to the runtime worker...');
  const response = await window.cosyvoiceRuntime.ping();
  const result = unwrapResponse<PingResult>(response);
  renderResult({
    action: 'ping',
    pong: result.pong,
    worker: result.state.worker,
  });
  applyState(result.state);
  logActivity('Ping completed.');
});

bindButton('infer-button', async () => {
  const input = collectInferenceInput();
  logActivity('Running infer_zero_shot. The first request may unpack the runtime and load the model.');
  const response = await window.cosyvoiceRuntime.inferZeroShot(input);
  const result = unwrapResponse<InferZeroShotResult>(response);
  lastInferResult = result;
  renderResult(result);
  applyState(result.state);
  revealButton.disabled = false;
  logActivity(`Inference completed. Output written to ${result.outputPath}`);
});

bindButton('reveal-button', async () => {
  if (!lastInferResult?.outputPath) {
    logActivity('No output file is available yet.');
    return;
  }

  const response = await window.cosyvoiceRuntime.showItemInFolder(lastInferResult.outputPath);
  unwrapResponse(response);
  logActivity(`Revealed output location for ${lastInferResult.outputPath}`);
});

revealButton.disabled = true;
void refreshState();

async function refreshState(): Promise<void> {
  const response = await window.cosyvoiceRuntime.getState();
  applyState(unwrapResponse(response));
}

function applyState(state: RuntimeState): void {
  modeBadge.textContent = state.isPackaged ? 'packaged' : 'development';
  bundleBadge.textContent = state.bundle.available ? 'available' : 'missing';
  bundleBadge.dataset.state = state.bundle.available ? 'good' : 'bad';

  const stateRows = [
    ['Bundle Source', state.bundle.source],
    ['Bundle Directory', state.bundle.directory],
    ['Bundle File', state.bundle.path ?? 'not found'],
    ['Runtime Root', state.paths.runtimeRoot ?? 'not available'],
    ['User Data', state.paths.userDataDir],
    ['Output Directory', state.paths.outputDir],
    ['Worker Log', state.paths.logPath],
    ['Worker Running', String(state.worker.running)],
    ['Worker PID', state.worker.pid ? String(state.worker.pid) : 'not started'],
    ['Loaded Model', state.worker.modelDir ?? 'not loaded'],
    ['Last Output', state.lastOutputPath ?? 'none'],
    ['Last Error', state.lastError ? `${state.lastError.code}: ${state.lastError.message}` : 'none'],
  ];

  stateGrid.innerHTML = stateRows
    .map(
      ([label, value]) => `
        <div class="state-item">
          <dt>${escapeHtml(label)}</dt>
          <dd>${escapeHtml(value)}</dd>
        </div>
      `,
    )
    .join('');
}

function bindButton(id: string, action: () => Promise<void>): void {
  const button = getElementById<HTMLButtonElement>(id);
  button.addEventListener('click', async () => {
    button.disabled = true;
    try {
      await action();
    } catch (error) {
      handleError(error);
    } finally {
      button.disabled = false;
    }
  });
}

function collectInferenceInput(): InferZeroShotInput {
  return {
    modelDir: modelDirInput.value,
    promptText: promptTextInput.value,
    promptWav: promptWavInput.value || undefined,
    text: textInput.value,
  };
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function getElementById<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) {
    throw new Error(`Element was not found: ${id}`);
  }
  return element as T;
}

function handleError(error: unknown): void {
  const normalizedError = normalizeError(error);
  renderResult({ error: normalizedError });
  logActivity(`${normalizedError.code}: ${normalizedError.message}`);
}

function logActivity(message: string): void {
  const timestamp = new Date().toLocaleTimeString();
  activityOutput.textContent = `[${timestamp}] ${message}\n${activityOutput.textContent}`.trim();
}

function normalizeError(error: unknown): RuntimeErrorShape {
  if (typeof error === 'object' && error && 'code' in error && 'message' in error) {
    return error as RuntimeErrorShape;
  }

  if (error instanceof Error) {
    return {
      code: 'UI_ERROR',
      message: error.message,
    };
  }

  return {
    code: 'UNKNOWN_ERROR',
    message: String(error),
  };
}

function renderResult(payload: unknown): void {
  resultOutput.textContent = JSON.stringify(payload, null, 2);
}

function unwrapResponse<T>(response: RuntimeResponse<T>): T {
  if (response.ok) {
    return response.data;
  }
  if ('error' in response) {
    throw response.error;
  }
  throw new Error('Response did not include an error payload.');
}
