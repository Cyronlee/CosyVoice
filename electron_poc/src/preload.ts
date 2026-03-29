import { contextBridge, ipcRenderer } from 'electron';

import type { AudioFileKind, InferenceInput, RuntimeApi } from './runtime/types';

const api: RuntimeApi = {
  chooseAudioFile: (kind: AudioFileKind) =>
    ipcRenderer.invoke('runtime:choose-audio-file', kind),
  chooseModelDir: () => ipcRenderer.invoke('runtime:choose-model-dir'),
  getState: () => ipcRenderer.invoke('runtime:get-state'),
  ping: () => ipcRenderer.invoke('runtime:ping'),
  runInference: (input: InferenceInput) =>
    ipcRenderer.invoke('runtime:run-inference', input),
  showItemInFolder: (targetPath: string) =>
    ipcRenderer.invoke('runtime:show-item-in-folder', targetPath),
};

contextBridge.exposeInMainWorld('cosyvoiceRuntime', api);
