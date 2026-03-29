import './index.css';
import type {
  InferenceInput,
  InferenceMode,
  InferenceResult,
  PingResult,
  RuntimeErrorShape,
  RuntimeResponse,
  RuntimeState,
} from './runtime/types';

const MODES: Array<{ description: string; id: InferenceMode; label: string }> = [
  {
    description: 'Prompt text + prompt wav cloning',
    id: 'zero_shot',
    label: 'Zero Shot',
  },
  {
    description: 'Cross-language synthesis with prompt wav',
    id: 'cross_lingual',
    label: 'Cross Lingual',
  },
  {
    description: 'Instruction-conditioned synthesis',
    id: 'instruct2',
    label: 'Instruct 2',
  },
  {
    description: 'Voice conversion',
    id: 'vc',
    label: 'Voice Conversion',
  },
];

const DEFAULT_TEXT = '你好，这是 Electron Forge 接入 CosyVoice runtime 的验证音频。';
const DEFAULT_PROMPT_TEXT =
  'You are a helpful assistant.<|endofprompt|>希望你以后能够做的比我还好呦。';
const DEFAULT_INSTRUCT_TEXT = '请用自然、清晰、稍微轻快一点的语气朗读。';

const appRoot = document.querySelector('#app');

if (!appRoot) {
  throw new Error('App root was not found.');
}

appRoot.innerHTML = `
  <div class="app-shell">
    <header class="topbar">
      <div class="brand">
        <p class="eyebrow">CosyVoice Desktop Runtime</p>
        <h1>Electron Packaging PoC</h1>
      </div>
      <div class="topbar-actions">
        <button id="ping-button" class="ghost">Ping Worker</button>
        <button id="debug-button" class="ghost">Diagnostics</button>
      </div>
    </header>

    <section class="workspace">
      <div class="status-row">
        <div id="bundle-pill" class="pill">Bundle: checking</div>
        <div id="worker-pill" class="pill">Worker: idle</div>
        <div id="mode-pill" class="pill">Mode: zero_shot</div>
      </div>

      <div class="field compact">
        <label for="model-dir">Model Directory</label>
        <div class="field-line">
          <input id="model-dir" type="text" placeholder="/path/to/Fun-CosyVoice3-0.5B-2512" />
          <button id="choose-model-button" class="ghost">Choose</button>
        </div>
      </div>

      <div class="field compact">
        <label for="prompt-wav">Prompt WAV</label>
        <div class="field-line">
          <input id="prompt-wav" type="text" placeholder="/path/to/zero_shot_prompt.wav" />
          <button id="choose-prompt-button" class="ghost">Choose</button>
          <button id="reset-prompt-button" class="ghost">Default</button>
        </div>
      </div>

      <section class="mode-switcher" aria-label="Inference mode">
        ${MODES.map(
          (mode) => `
            <button
              class="mode-chip"
              data-mode-button="${mode.id}"
              title="${mode.description}"
              type="button"
            >
              ${mode.label}
            </button>
          `,
        ).join('')}
      </section>

      <div class="form-grid">
        <div class="field mode-field" data-modes="zero_shot cross_lingual instruct2">
          <label for="text-input">Text</label>
          <textarea id="text-input" rows="4">${DEFAULT_TEXT}</textarea>
        </div>

        <div class="field mode-field" data-modes="zero_shot">
          <label for="prompt-text-input">Prompt Text</label>
          <textarea id="prompt-text-input" rows="4">${DEFAULT_PROMPT_TEXT}</textarea>
        </div>

        <div class="field mode-field" data-modes="instruct2">
          <label for="instruct-text-input">Instruction Text</label>
          <textarea id="instruct-text-input" rows="4">${DEFAULT_INSTRUCT_TEXT}</textarea>
        </div>

        <div class="field mode-field" data-modes="vc">
          <label for="source-wav">Source WAV</label>
          <div class="field-line">
            <input id="source-wav" type="text" placeholder="/path/to/source.wav" />
            <button id="choose-source-button" class="ghost">Choose</button>
          </div>
        </div>
      </div>

      <footer class="action-row">
        <div class="summary">
          <div id="summary-title" class="summary-title">Ready</div>
          <div id="summary-subtitle" class="summary-subtitle">Select a model directory to begin.</div>
        </div>
        <div class="action-buttons">
          <button id="reveal-button" class="ghost">Reveal Output</button>
          <button id="run-button" class="primary">Synthesize</button>
        </div>
      </footer>
    </section>
  </div>

  <dialog id="debug-modal" class="debug-modal">
    <div class="debug-panel">
      <div class="debug-head">
        <div>
          <p class="eyebrow">Diagnostics</p>
          <h2>Runtime Snapshot</h2>
        </div>
        <div class="debug-actions">
          <button id="refresh-debug-button" class="ghost">Refresh</button>
          <button id="close-debug-button" class="ghost">Close</button>
        </div>
      </div>
      <div class="debug-grid">
        <section>
          <h3>State</h3>
          <pre id="debug-state-output" class="debug-output">No state captured yet.</pre>
        </section>
        <section>
          <h3>Last Result</h3>
          <pre id="debug-result-output" class="debug-output">No action has run yet.</pre>
        </section>
      </div>
    </div>
  </dialog>
`;

const bundlePill = getElementById<HTMLElement>('bundle-pill');
const closeDebugButton = getElementById<HTMLButtonElement>('close-debug-button');
const debugButton = getElementById<HTMLButtonElement>('debug-button');
const debugModal = getElementById<HTMLDialogElement>('debug-modal');
const debugResultOutput = getElementById<HTMLElement>('debug-result-output');
const debugStateOutput = getElementById<HTMLElement>('debug-state-output');
const instructTextInput = getElementById<HTMLTextAreaElement>('instruct-text-input');
const modelDirInput = getElementById<HTMLInputElement>('model-dir');
const modePill = getElementById<HTMLElement>('mode-pill');
const promptTextInput = getElementById<HTMLTextAreaElement>('prompt-text-input');
const promptWavInput = getElementById<HTMLInputElement>('prompt-wav');
const refreshDebugButton = getElementById<HTMLButtonElement>('refresh-debug-button');
const revealButton = getElementById<HTMLButtonElement>('reveal-button');
const runButton = getElementById<HTMLButtonElement>('run-button');
const sourceWavInput = getElementById<HTMLInputElement>('source-wav');
const summarySubtitle = getElementById<HTMLElement>('summary-subtitle');
const summaryTitle = getElementById<HTMLElement>('summary-title');
const textInput = getElementById<HTMLTextAreaElement>('text-input');
const workerPill = getElementById<HTMLElement>('worker-pill');

let currentMode: InferenceMode = 'zero_shot';
let lastResult: InferenceResult | PingResult | RuntimeErrorShape | null = null;
let lastState: RuntimeState | null = null;

bindButton('choose-model-button', async () => {
  const response = await window.cosyvoiceRuntime.chooseModelDir();
  const selectedPath = unwrapResponse(response);
  if (selectedPath) {
    modelDirInput.value = selectedPath;
    console.info('[CosyVoice UI] model directory selected', selectedPath);
    setSummary('Model selected', selectedPath);
  }
});

bindButton('choose-prompt-button', async () => {
  const response = await window.cosyvoiceRuntime.chooseAudioFile('prompt');
  const selectedPath = unwrapResponse(response);
  if (selectedPath) {
    promptWavInput.value = selectedPath;
    console.info('[CosyVoice UI] prompt wav selected', selectedPath);
    setSummary('Prompt updated', selectedPath);
  }
});

bindButton('reset-prompt-button', async () => {
  promptWavInput.value = lastState?.paths.defaultPromptWav ?? '';
  console.info('[CosyVoice UI] prompt wav reset', promptWavInput.value);
  setSummary('Prompt reset', promptWavInput.value || 'Using runtime fallback prompt WAV.');
});

bindButton('choose-source-button', async () => {
  const response = await window.cosyvoiceRuntime.chooseAudioFile('source');
  const selectedPath = unwrapResponse(response);
  if (selectedPath) {
    sourceWavInput.value = selectedPath;
    console.info('[CosyVoice UI] source wav selected', selectedPath);
    setSummary('Source updated', selectedPath);
  }
});

bindButton('ping-button', async () => {
  const response = await window.cosyvoiceRuntime.ping();
  const result = unwrapResponse<PingResult>(response);
  console.info('[CosyVoice UI] ping result', result);
  lastResult = result;
  applyState(result.state);
  syncDebugModal();
  setSummary('Worker reachable', 'Ping completed successfully.');
});

bindButton('run-button', async () => {
  const request = collectInferenceInput();
  console.info('[CosyVoice UI] running inference', request);
  const response = await window.cosyvoiceRuntime.runInference(request);
  const result = unwrapResponse<InferenceResult>(response);
  console.info('[CosyVoice UI] inference result', result);
  lastResult = result;
  applyState(result.state);
  syncDebugModal();
  revealButton.disabled = false;
  setSummary(
    `${labelForMode(result.mode)} completed`,
    `${result.outputPath} · ${result.durationSeconds}s · ${result.inferSeconds}s`,
  );
});

bindButton('reveal-button', async () => {
  const outputPath = lastResult && 'outputPath' in lastResult ? lastResult.outputPath : null;
  if (!outputPath) {
    setSummary('No output yet', 'Run an inference first.');
    return;
  }

  const response = await window.cosyvoiceRuntime.showItemInFolder(outputPath);
  unwrapResponse(response);
  console.info('[CosyVoice UI] revealed output', outputPath);
  setSummary('Output revealed', outputPath);
});

debugButton.addEventListener('click', async () => {
  if (!debugModal.open) {
    debugModal.showModal();
  }
  await refreshDebugState();
});

closeDebugButton.addEventListener('click', () => {
  debugModal.close();
});

refreshDebugButton.addEventListener('click', async () => {
  await refreshDebugState();
});

debugModal.addEventListener('click', (event) => {
  const target = event.target as HTMLElement;
  if (target === debugModal) {
    debugModal.close();
  }
});

for (const mode of MODES) {
  const button = document.querySelector<HTMLElement>(`[data-mode-button="${mode.id}"]`);
  if (!button) {
    continue;
  }
  button.addEventListener('click', () => {
    currentMode = mode.id;
    applyMode(mode.id);
    console.info('[CosyVoice UI] mode changed', mode.id);
    setSummary(labelForMode(mode.id), mode.description);
  });
}

revealButton.disabled = true;
applyMode(currentMode);
void refreshState();

async function bindButton(id: string, action: () => Promise<void>): Promise<void> {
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

function applyMode(mode: InferenceMode): void {
  modePill.textContent = `Mode: ${labelForMode(mode)}`;
  runButton.textContent = mode === 'vc' ? 'Convert Voice' : 'Synthesize';

  for (const button of document.querySelectorAll<HTMLElement>('[data-mode-button]')) {
    button.dataset.active = String(button.dataset.modeButton === mode);
  }

  for (const section of document.querySelectorAll<HTMLElement>('[data-modes]')) {
    const modes = (section.dataset.modes ?? '').split(' ');
    section.hidden = !modes.includes(mode);
  }
}

function applyState(state: RuntimeState): void {
  lastState = state;
  bundlePill.textContent = state.bundle.available ? 'Bundle: ready' : 'Bundle: missing';
  bundlePill.dataset.state = state.bundle.available ? 'good' : 'bad';
  workerPill.textContent = state.worker.running ? 'Worker: running' : 'Worker: idle';
  workerPill.dataset.state = state.worker.running ? 'good' : 'neutral';

  if (!promptWavInput.value && state.paths.defaultPromptWav) {
    promptWavInput.value = state.paths.defaultPromptWav;
  }

  syncDebugModal();
}

function collectInferenceInput(): InferenceInput {
  switch (currentMode) {
    case 'zero_shot':
      return {
        mode: 'zero_shot',
        modelDir: modelDirInput.value,
        promptText: promptTextInput.value,
        promptWav: promptWavInput.value || undefined,
        text: textInput.value,
      };
    case 'cross_lingual':
      return {
        mode: 'cross_lingual',
        modelDir: modelDirInput.value,
        promptWav: promptWavInput.value || undefined,
        text: textInput.value,
      };
    case 'instruct2':
      return {
        instructText: instructTextInput.value,
        mode: 'instruct2',
        modelDir: modelDirInput.value,
        promptWav: promptWavInput.value || undefined,
        text: textInput.value,
      };
    case 'vc':
      return {
        mode: 'vc',
        modelDir: modelDirInput.value,
        promptWav: promptWavInput.value || undefined,
        sourceWav: sourceWavInput.value,
      };
    default:
      return assertNever(currentMode);
  }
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
  console.error('[CosyVoice UI] action failed', normalizedError);
  lastResult = normalizedError;
  syncDebugModal();
  setSummary(normalizedError.code, normalizedError.message);
}

function labelForMode(mode: InferenceMode): string {
  return MODES.find((item) => item.id === mode)?.label ?? mode;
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

async function refreshDebugState(): Promise<void> {
  await refreshState();
  syncDebugModal();
}

async function refreshState(): Promise<void> {
  const response = await window.cosyvoiceRuntime.getState();
  const state = unwrapResponse(response);
  console.info('[CosyVoice UI] state refreshed', state);
  applyState(state);
}

function setSummary(title: string, subtitle: string): void {
  summaryTitle.textContent = title;
  summarySubtitle.textContent = subtitle;
}

function syncDebugModal(): void {
  debugStateOutput.textContent = JSON.stringify(lastState, null, 2);
  debugResultOutput.textContent = JSON.stringify(lastResult, null, 2);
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

function assertNever(value: never): never {
  throw new Error(`Unhandled renderer mode: ${value}`);
}
