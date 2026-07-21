const path = require('path');
const { app, BrowserWindow, ipcMain, nativeImage } = require('electron');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const { PersonaAgent } = require('dual-persona-core');

// mic's underlying child process (e.g. sox) can emit an async spawn error
// that isn't routed through our own stream error handling — left unguarded
// that's an uncaught exception that hard-crashes the whole app to a raw JS
// error dialog. Log and keep the app alive instead.
process.on('uncaughtException', (err) => {
  console.error('[Jarvis] uncaughtException:', err);
});

// In dev the model lives alongside the app source; once packaged it's
// copied into resources/vosk-model by electron-builder's extraResources.
const voskModelPath = app.isPackaged
  ? path.join(process.resourcesPath, 'vosk-model')
  : path.join(__dirname, '..', 'vosk-model');

const config = {
  personaName: 'Jarvis',
  wakeWord: 'jarvis',
  // NOTE: MODEL_ID still defaults to "yarvis" — that's the Open WebUI
  // Model id already configured server-side (persona system prompt, etc.),
  // unrelated to the app's wake word/branding. Only rename this if the
  // Open WebUI Model itself is renamed too.
  modelId: process.env.MODEL_ID || 'yarvis',
  ttsVoice: process.env.TTS_VOICE || 'en-GB-RyanNeural',
  themeColor: '#2F6FED',
  voskModelPath,
  micDevice: process.env.MIC_DEVICE,
};

const deps = {
  baseUrl: process.env.OPENWEBUI_BASE_URL,
  apiToken: process.env.OPENWEBUI_API_TOKEN,
};

let mainWindow;
let agent;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 480,
    height: 640,
    title: 'Jarvis',
    icon: nativeImage.createFromPath(path.join(__dirname, '..', 'assets', 'icon.png')),
    backgroundColor: '#0B1220',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  mainWindow.setMenuBarVisibility(false);
  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));
}

function wireAgent() {
  if (!deps.baseUrl || !deps.apiToken) {
    console.error('[Jarvis] Missing OPENWEBUI_BASE_URL / OPENWEBUI_API_TOKEN — set them in apps/jarvis/.env');
  }

  agent = new PersonaAgent(config, deps);

  agent.on('state', (state) => mainWindow?.webContents.send('agent:state', state));
  agent.on('partial', (text) => mainWindow?.webContents.send('agent:partial', text));
  agent.on('transcript', (text) => mainWindow?.webContents.send('agent:transcript', text));
  agent.on('response', (text) => mainWindow?.webContents.send('agent:response', text));
  agent.on('audio', (buffer) => mainWindow?.webContents.send('agent:audio', buffer.toString('base64')));
  agent.on('error', (err) => {
    console.error('[Jarvis] agent error:', err);
    mainWindow?.webContents.send('agent:error', String(err?.message || err));
  });

  agent.start();
}

ipcMain.on('renderer:playback-done', () => {
  agent?.confirmPlaybackDone();
});

app.whenReady().then(() => {
  createWindow();
  wireAgent();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  agent?.stop();
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', () => {
  agent?.stop();
});
