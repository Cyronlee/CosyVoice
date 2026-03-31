import { app, BrowserWindow, ipcMain } from 'electron';
import path from 'node:path';
import started from 'electron-squirrel-startup';

import { RuntimeManager, serializeRuntimeError } from './runtime/runtime-manager';
import type { RuntimeResponse } from './runtime/types';

// Handle creating/removing shortcuts on Windows when installing/uninstalling.
if (started) {
  app.quit();
}

const runtimeManager = new RuntimeManager();

const createWindow = () => {
  const mainWindow = new BrowserWindow({
    backgroundColor: '#f5f0e8',
    height: 920,
    minHeight: 760,
    minWidth: 960,
    width: 1220,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
    },
  });

  if (MAIN_WINDOW_VITE_DEV_SERVER_URL) {
    mainWindow.loadURL(MAIN_WINDOW_VITE_DEV_SERVER_URL);
  } else {
    mainWindow.loadFile(
      path.join(__dirname, `../renderer/${MAIN_WINDOW_VITE_NAME}/index.html`),
    );
  }

  runtimeManager.attachWindow(mainWindow);

};

const wrapHandler = <T>(handler: () => Promise<T>): (() => Promise<RuntimeResponse<T>>) => {
  return async () => {
    try {
      return { data: await handler(), ok: true as const };
    } catch (error) {
      return { error: serializeRuntimeError(error), ok: false as const };
    }
  };
};

ipcMain.handle('runtime:get-state', wrapHandler(() => runtimeManager.getState()));
ipcMain.handle('runtime:choose-model-dir', wrapHandler(() => runtimeManager.chooseModelDir()));
ipcMain.handle('runtime:choose-audio-file', (_event, kind) => {
  return wrapHandler(() => runtimeManager.chooseAudioFile(kind))();
});
ipcMain.handle('runtime:list-speakers', (_event, modelDir) => {
  return wrapHandler(() => runtimeManager.listSpeakers(modelDir))();
});
ipcMain.handle('runtime:ping', wrapHandler(() => runtimeManager.ping()));
ipcMain.handle('runtime:run-inference', (_event, input) => {
  return wrapHandler(() => runtimeManager.runInference(input))();
});
ipcMain.handle('runtime:show-item-in-folder', (_event, targetPath) => {
  return wrapHandler(async (): Promise<null> => {
    await runtimeManager.showItemInFolder(targetPath);
    return null;
  })();
});

app.on('ready', createWindow);

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow();
  }
});

app.on('before-quit', () => {
  void runtimeManager.dispose();
});
