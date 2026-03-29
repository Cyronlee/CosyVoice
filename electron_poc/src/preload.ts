import { contextBridge, ipcRenderer } from 'electron';

import type { InferZeroShotInput, RuntimeApi } from './runtime/types';

const api: RuntimeApi = {
  chooseModelDir: () => ipcRenderer.invoke('runtime:choose-model-dir'),
  choosePromptWav: () => ipcRenderer.invoke('runtime:choose-prompt-wav'),
  getState: () => ipcRenderer.invoke('runtime:get-state'),
  inferZeroShot: (input: InferZeroShotInput) =>
    ipcRenderer.invoke('runtime:infer-zero-shot', input),
  ping: () => ipcRenderer.invoke('runtime:ping'),
  showItemInFolder: (targetPath: string) =>
    ipcRenderer.invoke('runtime:show-item-in-folder', targetPath),
};

contextBridge.exposeInMainWorld('cosyvoiceRuntime', api);
