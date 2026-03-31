import './index.css';
import type {
  InferenceInput,
  InferenceMode,
  InferenceResult,
  ListSpeakersResult,
  PingResult,
  RuntimeErrorShape,
  RuntimeLogEntry,
  RuntimeResponse,
  RuntimeState,
} from './runtime/types';

interface ModeConfig {
  description: string;
  id: InferenceMode;
  label: string;
  note: string;
  promptTextLabel: string;
  promptTextPlaceholder: string;
  textLabel: string;
  textPlaceholder: string;
}

const MODE_CONFIGS: ModeConfig[] = [
  {
    description: 'Use built-in speaker ids from spk2info.pt',
    id: 'sft',
    label: 'SFT',
    note: 'CosyVoice3 下此模式可用，但文本必须包含 <|endofprompt|>。',
    promptTextLabel: 'Prompt Text',
    promptTextPlaceholder: '',
    textLabel: 'Text',
    textPlaceholder: 'You are a helpful assistant.<|endofprompt|>你好，这是 SFT 测试。',
  },
  {
    description: 'Prompt text + prompt wav cloning',
    id: 'zero_shot',
    label: 'Zero Shot',
    note: 'CosyVoice3 下 prompt text 必须包含 <|endofprompt|>。可选择注册 zero-shot speaker 并复用。',
    promptTextLabel: 'Prompt Text',
    promptTextPlaceholder: 'You are a helpful assistant.<|endofprompt|>希望你以后能够做的比我还好呦。',
    textLabel: 'Text',
    textPlaceholder: '你好，这是 zero shot 测试。',
  },
  {
    description: 'Cross-language synthesis with prompt wav',
    id: 'cross_lingual',
    label: 'Cross Lingual',
    note: 'CosyVoice3 下 text 必须包含 <|endofprompt|>，可直接在文本中放语言标签。',
    promptTextLabel: 'Prompt Text',
    promptTextPlaceholder: '',
    textLabel: 'Text',
    textPlaceholder:
      'You are a helpful assistant.<|endofprompt|><|en|>Hello, this is a cross lingual test.',
  },
  {
    description: 'CosyVoice 1.x built-in speaker + instruction',
    id: 'instruct',
    label: 'Instruct',
    note: '该模式会在 CosyVoice3 下明确报错，保留是为了与脚本和文档功能面保持一致。',
    promptTextLabel: 'Instruction Text',
    promptTextPlaceholder: '请用自然、清晰、稍微轻快一点的语气朗读。',
    textLabel: 'Text',
    textPlaceholder: '你好，这是 instruct 测试。',
  },
  {
    description: 'Prompt wav + instruction control',
    id: 'instruct2',
    label: 'Instruct 2',
    note: 'CosyVoice3 下 prompt text 必须包含 <|endofprompt|>，也可以复用已注册的 zero-shot speaker。',
    promptTextLabel: 'Prompt / Instruction Text',
    promptTextPlaceholder: 'You are a helpful assistant. 请用尽可能快地语速说一句话。<|endofprompt|>',
    textLabel: 'Text',
    textPlaceholder: '请把这句话说得更快一点。',
  },
  {
    description: 'Preserve source content and convert voice timbre',
    id: 'vc',
    label: 'Voice Conversion',
    note: 'VC 模式只使用 source wav 与 prompt wav，不使用 text / prompt text。',
    promptTextLabel: 'Prompt Text',
    promptTextPlaceholder: '',
    textLabel: 'Text',
    textPlaceholder: '',
  },
];

const MODE_CONFIG_BY_ID = Object.fromEntries(
  MODE_CONFIGS.map((config) => [config.id, config]),
) as Record<InferenceMode, ModeConfig>;

const PLACEHOLDERS = {
  modelDir: '/Users/siyuan.li/Workspace/models/Fun-CosyVoice3-0.5B-2512',
  promptWav: '/Users/siyuan.li/Workspace/github/CosyVoice/asset/zero_shot_prompt.wav',
  sourceWav: '/Users/siyuan.li/Workspace/github/CosyVoice/asset/cross_lingual_prompt.wav',
  spkId: '中文女',
  zeroShotSpkId: 'my_zero_shot_spk',
};

const appRoot = document.querySelector('#app');

if (!appRoot) {
  throw new Error('App root was not found.');
}

appRoot.innerHTML = `
  <div class="app-shell">
    <header class="topbar">
      <div class="brand">
        <p class="eyebrow">CosyVoice Desktop Runtime</p>
        <h1>Electron Local Infer Workbench</h1>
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
        <div id="mode-pill" class="pill">Mode: sft</div>
        <div id="speaker-pill" class="pill">Speakers: unknown</div>
      </div>

      <div class="field compact">
        <label for="model-dir">Model Directory</label>
        <div class="field-line">
          <input id="model-dir" type="text" value="${PLACEHOLDERS.modelDir}" placeholder="${PLACEHOLDERS.modelDir}" />
          <button id="choose-model-button" class="ghost">Choose</button>
        </div>
      </div>

      <section class="control-grid">
        <div class="field compact mode-field" data-modes="zero_shot cross_lingual instruct2 vc">
          <label for="prompt-wav">Prompt WAV</label>
          <div class="field-line">
            <input id="prompt-wav" type="text" value="${PLACEHOLDERS.promptWav}" placeholder="${PLACEHOLDERS.promptWav}" />
            <button id="choose-prompt-button" class="ghost">Choose</button>
            <button id="reset-prompt-button" class="ghost">Default</button>
          </div>
        </div>

        <div class="field compact mode-field" data-modes="vc">
          <label for="source-wav">Source WAV</label>
          <div class="field-line">
            <input id="source-wav" type="text" value="${PLACEHOLDERS.sourceWav}" placeholder="${PLACEHOLDERS.sourceWav}" />
            <button id="choose-source-button" class="ghost">Choose</button>
          </div>
        </div>

        <div class="field compact">
          <label for="speed-input">Speed</label>
          <input id="speed-input" type="number" min="0.1" step="0.1" value="1.0" placeholder="1.0" />
        </div>

        <div class="toggle-grid">
          <label class="toggle-card">
            <input id="stream-input" type="checkbox" />
            <span>Stream Output</span>
          </label>
          <label class="toggle-card">
            <input id="text-frontend-input" type="checkbox" checked />
            <span>Text Frontend</span>
          </label>
        </div>
      </section>

      <section class="mode-switcher" aria-label="Inference mode">
        ${MODE_CONFIGS.map(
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

      <div id="mode-note" class="mode-note"></div>

      <div class="form-grid">
        <div class="field mode-field" data-modes="sft instruct">
            <label for="spk-id-input">Speaker ID</label>
            <select id="spk-id-input"></select>
        </div>

        <div class="field mode-field" data-modes="zero_shot cross_lingual instruct2">
            <label for="zero-shot-spk-id-input">Zero Shot Speaker ID</label>
            <select id="zero-shot-spk-id-input"></select>
        </div>

        <div class="field mode-field" data-modes="zero_shot">
            <label for="register-zero-shot-spk-input">Register Zero Shot Speaker</label>
            <input
              id="register-zero-shot-spk-input"
              type="text"
              value="${PLACEHOLDERS.zeroShotSpkId}"
              placeholder="${PLACEHOLDERS.zeroShotSpkId}"
            />
        </div>

        <div class="field mode-field" data-modes="sft zero_shot cross_lingual instruct instruct2">
            <label id="text-input-label" for="text-input">Text</label>
            <textarea id="text-input" rows="4"></textarea>
        </div>

        <div class="field mode-field" data-modes="zero_shot instruct instruct2">
            <label id="prompt-text-input-label" for="prompt-text-input">Prompt Text</label>
            <textarea id="prompt-text-input" rows="4"></textarea>
        </div>
      </div>

      <section class="playback-panel">
        <div class="playback-head">
          <div>
            <p class="eyebrow">Playback</p>
            <h2>Recent Output</h2>
          </div>
          <div id="playback-meta" class="playback-meta">No audio generated yet.</div>
        </div>
        <div id="playback-file-list" class="playback-file-list"></div>
        <audio id="output-audio" class="output-audio" controls preload="metadata"></audio>
      </section>

      <footer class="action-row">
        <div class="summary">
          <div id="summary-title" class="summary-title">Ready</div>
          <div id="summary-subtitle" class="summary-subtitle">Select a model directory to begin.</div>
        </div>
        <div class="action-buttons">
          <button id="reveal-button" class="ghost">Reveal Output</button>
          <button id="run-button" class="primary">Run</button>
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
        <section class="debug-wide">
          <h3>Backend Logs</h3>
          <pre id="debug-log-output" class="debug-output">No backend logs yet.</pre>
        </section>
      </div>
    </div>
  </dialog>
`;

const bundlePill = getElementById<HTMLElement>('bundle-pill');
const closeDebugButton = getElementById<HTMLButtonElement>('close-debug-button');
const debugButton = getElementById<HTMLButtonElement>('debug-button');
const debugLogOutput = getElementById<HTMLElement>('debug-log-output');
const debugModal = getElementById<HTMLDialogElement>('debug-modal');
const debugResultOutput = getElementById<HTMLElement>('debug-result-output');
const debugStateOutput = getElementById<HTMLElement>('debug-state-output');
const modeNote = getElementById<HTMLElement>('mode-note');
const modePill = getElementById<HTMLElement>('mode-pill');
const modelDirInput = getElementById<HTMLInputElement>('model-dir');
const promptTextInput = getElementById<HTMLTextAreaElement>('prompt-text-input');
const promptTextInputLabel = getElementById<HTMLElement>('prompt-text-input-label');
const promptWavInput = getElementById<HTMLInputElement>('prompt-wav');
const outputAudio = getElementById<HTMLAudioElement>('output-audio');
const playbackFileList = getElementById<HTMLElement>('playback-file-list');
const playbackMeta = getElementById<HTMLElement>('playback-meta');
const refreshDebugButton = getElementById<HTMLButtonElement>('refresh-debug-button');
const registerZeroShotSpkInput = getElementById<HTMLInputElement>('register-zero-shot-spk-input');
const revealButton = getElementById<HTMLButtonElement>('reveal-button');
const runButton = getElementById<HTMLButtonElement>('run-button');
const sourceWavInput = getElementById<HTMLInputElement>('source-wav');
const speakerPill = getElementById<HTMLElement>('speaker-pill');
const speedInput = getElementById<HTMLInputElement>('speed-input');
const spkIdInput = getElementById<HTMLSelectElement>('spk-id-input');
const streamInput = getElementById<HTMLInputElement>('stream-input');
const summarySubtitle = getElementById<HTMLElement>('summary-subtitle');
const summaryTitle = getElementById<HTMLElement>('summary-title');
const textFrontendInput = getElementById<HTMLInputElement>('text-frontend-input');
const textInput = getElementById<HTMLTextAreaElement>('text-input');
const textInputLabel = getElementById<HTMLElement>('text-input-label');
const workerPill = getElementById<HTMLElement>('worker-pill');
const zeroShotSpkIdInput = getElementById<HTMLSelectElement>('zero-shot-spk-id-input');

let availableSpeakers: string[] = [];
let currentMode: InferenceMode = 'sft';
let lastResult: InferenceResult | ListSpeakersResult | PingResult | RuntimeErrorShape | null = null;
let lastState: RuntimeState | null = null;
let playbackFiles: string[] = [];
let runtimeLogs: RuntimeLogEntry[] = [];

window.cosyvoiceRuntime.onRuntimeLog((entry) => {
  runtimeLogs = [...runtimeLogs, entry].slice(-500);
  const prefix = `[runtime:${entry.source}/${entry.stream}]`;
  if (entry.stream === 'stderr') {
    console.error(prefix, entry.message);
  } else {
    console.info(prefix, entry.message);
  }
  syncDebugModal();
});

bindButton('choose-model-button', async () => {
  const response = await window.cosyvoiceRuntime.chooseModelDir();
  const selectedPath = unwrapResponse(response);
  if (selectedPath) {
    modelDirInput.value = selectedPath;
    await fetchSpeakers();
    setSummary('Model selected', selectedPath);
  }
});

bindButton('choose-prompt-button', async () => {
  const response = await window.cosyvoiceRuntime.chooseAudioFile('prompt');
  const selectedPath = unwrapResponse(response);
  if (selectedPath) {
    promptWavInput.value = selectedPath;
    setSummary('Prompt WAV selected', selectedPath);
  }
});

bindButton('reset-prompt-button', async () => {
  promptWavInput.value = lastState?.paths.defaultPromptWav ?? '';
  setSummary(
    'Prompt WAV reset',
    promptWavInput.value || 'Using empty prompt path until the mode requires one.',
  );
});

bindButton('choose-source-button', async () => {
  const response = await window.cosyvoiceRuntime.chooseAudioFile('source');
  const selectedPath = unwrapResponse(response);
  if (selectedPath) {
    sourceWavInput.value = selectedPath;
    setSummary('Source WAV selected', selectedPath);
  }
});

bindButton('ping-button', async () => {
  const response = await window.cosyvoiceRuntime.ping();
  const result = unwrapResponse<PingResult>(response);
  lastResult = result;
  applyState(result.state);
  syncDebugModal();
  setSummary('Worker reachable', 'Ping completed successfully.');
});

bindButton('run-button', async () => {
  const request = collectInferenceInput();
  const response = await window.cosyvoiceRuntime.runInference(request);
  const result = unwrapResponse<InferenceResult>(response);
  lastResult = result;
  applyState(result.state);
  updatePlayback(result.outputFiles, result.outputPath);
  syncDebugModal();
  revealButton.disabled = false;
  setSummary(
    `${labelForMode(result.mode)} completed`,
    `${result.outputPath} · ${result.durationSeconds}s · ${result.inferSeconds}s`,
  );

  if (request.mode === 'zero_shot' && request.registerZeroShotSpk?.trim()) {
    await fetchSpeakers();
  }
});

bindButton('reveal-button', async () => {
  const outputPath = lastResult && 'outputPath' in lastResult ? lastResult.outputPath : null;
  if (!outputPath) {
    setSummary('No output yet', 'Run an inference first.');
    return;
  }

  const response = await window.cosyvoiceRuntime.showItemInFolder(outputPath);
  unwrapResponse(response);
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

for (const mode of MODE_CONFIGS) {
  const button = document.querySelector<HTMLElement>(`[data-mode-button="${mode.id}"]`);
  if (!button) {
    continue;
  }
  button.addEventListener('click', () => {
    currentMode = mode.id;
    applyMode(mode.id);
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
  const config = MODE_CONFIG_BY_ID[mode];

  modePill.textContent = `Mode: ${config.label}`;
  modeNote.textContent = config.note;
  modeNote.dataset.kind = mode === 'instruct' ? 'warning' : 'info';
  runButton.textContent = mode === 'vc' ? 'Convert Voice' : 'Run Inference';

  textInputLabel.textContent = config.textLabel;
  textInput.placeholder = config.textPlaceholder;
  if (!textInput.value || textInput.dataset.modeValue !== mode) {
    textInput.value = config.textPlaceholder;
    textInput.dataset.modeValue = mode;
  }
  promptTextInputLabel.textContent = config.promptTextLabel;
  promptTextInput.placeholder = config.promptTextPlaceholder;
  if (!promptTextInput.value || promptTextInput.dataset.modeValue !== mode) {
    promptTextInput.value = config.promptTextPlaceholder;
    promptTextInput.dataset.modeValue = mode;
  }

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

  const workerLabel = state.worker.family
    ? `Worker: ${state.worker.running ? 'running' : 'idle'} / ${state.worker.family}`
    : `Worker: ${state.worker.running ? 'running' : 'idle'}`;
  workerPill.textContent = workerLabel;
  workerPill.dataset.state = state.worker.running ? 'good' : 'neutral';

  speakerPill.textContent = availableSpeakers.length > 0
    ? `Speakers: ${availableSpeakers.length}`
    : 'Speakers: unknown';
  speakerPill.dataset.state = availableSpeakers.length > 0 ? 'good' : 'neutral';

  if (!promptWavInput.value && state.paths.defaultPromptWav) {
    promptWavInput.value = state.paths.defaultPromptWav;
  }

  syncDebugModal();
}

function collectInferenceInput(): InferenceInput {
  const speed = Number.parseFloat(speedInput.value);
  if (!Number.isFinite(speed) || speed <= 0) {
    throw new Error('Speed must be greater than 0.');
  }

  const shared = {
    modelDir: modelDirInput.value,
    speed,
    stream: streamInput.checked,
    textFrontend: textFrontendInput.checked,
  };

  switch (currentMode) {
    case 'sft':
      return {
        ...shared,
        mode: 'sft',
        spkId: spkIdInput.value,
        text: textInput.value,
      };
    case 'zero_shot':
      return {
        ...shared,
        mode: 'zero_shot',
        promptText: promptTextInput.value,
        promptWav: promptWavInput.value || undefined,
        registerZeroShotSpk: registerZeroShotSpkInput.value || undefined,
        text: textInput.value,
        zeroShotSpkId: zeroShotSpkIdInput.value || undefined,
      };
    case 'cross_lingual':
      return {
        ...shared,
        mode: 'cross_lingual',
        promptWav: promptWavInput.value || undefined,
        text: textInput.value,
        zeroShotSpkId: zeroShotSpkIdInput.value || undefined,
      };
    case 'instruct':
      return {
        ...shared,
        mode: 'instruct',
        promptText: promptTextInput.value,
        spkId: spkIdInput.value,
        text: textInput.value,
      };
    case 'instruct2':
      return {
        ...shared,
        mode: 'instruct2',
        promptText: promptTextInput.value,
        promptWav: promptWavInput.value || undefined,
        text: textInput.value,
        zeroShotSpkId: zeroShotSpkIdInput.value || undefined,
      };
    case 'vc':
      return {
        ...shared,
        mode: 'vc',
        promptWav: promptWavInput.value || undefined,
        sourceWav: sourceWavInput.value,
      };
    default:
      return assertNever(currentMode);
  }
}

async function fetchSpeakers(): Promise<ListSpeakersResult> {
  const response = await window.cosyvoiceRuntime.listSpeakers(modelDirInput.value);
  const result = unwrapResponse<ListSpeakersResult>(response);
  availableSpeakers = result.speakers;
  syncSpeakerOptions();
  lastResult = result;
  applyState(result.state);
  syncDebugModal();
  return result;
}

function syncSpeakerOptions(): void {
  const spkOptionsMarkup = availableSpeakers.length > 0
    ? availableSpeakers
        .map((speaker) => `<option value="${escapeHtml(speaker)}">${escapeHtml(speaker)}</option>`)
        .join('')
    : `<option value="">No speakers loaded</option>`;
  const zeroShotOptionsMarkup = [
    `<option value="">Use prompt wav</option>`,
    ...availableSpeakers.map(
      (speaker) => `<option value="${escapeHtml(speaker)}">${escapeHtml(speaker)}</option>`,
    ),
  ].join('');

  spkIdInput.innerHTML = spkOptionsMarkup;
  zeroShotSpkIdInput.innerHTML = zeroShotOptionsMarkup;
  if (availableSpeakers.includes(PLACEHOLDERS.spkId)) {
    spkIdInput.value = PLACEHOLDERS.spkId;
  } else if (availableSpeakers.length > 0) {
    spkIdInput.value = availableSpeakers[0];
  }
  zeroShotSpkIdInput.value = availableSpeakers.includes(PLACEHOLDERS.zeroShotSpkId)
    ? PLACEHOLDERS.zeroShotSpkId
    : '';
  speakerPill.textContent = availableSpeakers.length > 0
    ? `Speakers: ${availableSpeakers.length}`
    : 'Speakers: unknown';
  speakerPill.dataset.state = availableSpeakers.length > 0 ? 'good' : 'neutral';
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
  lastResult = normalizedError;
  updatePlayback([], null);
  syncDebugModal();
  setSummary(normalizedError.code, normalizedError.message);
}

function labelForMode(mode: InferenceMode): string {
  return MODE_CONFIG_BY_ID[mode].label;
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
  applyState(state);
  if (modelDirInput.value.trim()) {
    try {
      await fetchSpeakers();
    } catch (error) {
      handleError(error);
    }
  }
}

function setSummary(title: string, subtitle: string): void {
  summaryTitle.textContent = title;
  summarySubtitle.textContent = subtitle;
}

function updatePlayback(files: string[], selectedPath: string | null): void {
  playbackFiles = files;

  if (files.length === 0 || !selectedPath) {
    playbackMeta.textContent = 'No audio generated yet.';
    playbackFileList.innerHTML = '';
    outputAudio.removeAttribute('src');
    outputAudio.load();
    return;
  }

  playbackMeta.textContent = files.length === 1
    ? selectedPath
    : `${files.length} files generated. Selected: ${selectedPath}`;

  playbackFileList.innerHTML = files
    .map((filePath) => {
      const active = filePath === selectedPath;
      return `
        <button
          class="playback-chip"
          data-playback-file="${escapeHtml(filePath)}"
          data-active="${String(active)}"
          type="button"
        >
          ${escapeHtml(fileNameFromPath(filePath))}
        </button>
      `;
    })
    .join('');

  for (const button of playbackFileList.querySelectorAll<HTMLButtonElement>('[data-playback-file]')) {
    button.addEventListener('click', () => {
      const filePath = button.dataset.playbackFile;
      if (!filePath) {
        return;
      }
      setPlaybackSource(filePath);
    });
  }

  setPlaybackSource(selectedPath);
}

function setPlaybackSource(filePath: string): void {
  playbackMeta.textContent = playbackFiles.length === 1
    ? filePath
    : `${playbackFiles.length} files generated. Selected: ${filePath}`;

  for (const button of playbackFileList.querySelectorAll<HTMLButtonElement>('[data-playback-file]')) {
    button.dataset.active = String(button.dataset.playbackFile === filePath);
  }

  outputAudio.src = toFileUrl(filePath);
  outputAudio.load();
}

function syncDebugModal(): void {
  debugStateOutput.textContent = JSON.stringify(lastState, null, 2);
  debugResultOutput.textContent = JSON.stringify(lastResult, null, 2);
  debugLogOutput.textContent = runtimeLogs.length > 0
    ? runtimeLogs
        .map((entry) => `[${entry.timestamp}] [${entry.source}/${entry.stream}] ${entry.message}`)
        .join('\n')
    : 'No backend logs yet.';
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

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function fileNameFromPath(filePath: string): string {
  const segments = filePath.replaceAll('\\', '/').split('/');
  return segments[segments.length - 1] || filePath;
}

function toFileUrl(filePath: string): string {
  const normalizedPath = filePath.replaceAll('\\', '/');
  if (/^[A-Za-z]:\//.test(normalizedPath)) {
    return encodeURI(`file:///${normalizedPath}`);
  }
  return encodeURI(`file://${normalizedPath.startsWith('/') ? normalizedPath : `/${normalizedPath}`}`);
}

function assertNever(value: never): never {
  throw new Error(`Unhandled renderer mode: ${value}`);
}
