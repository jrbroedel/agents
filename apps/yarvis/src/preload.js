const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('agentBridge', {
  onState: (cb) => ipcRenderer.on('agent:state', (_e, state) => cb(state)),
  onPartial: (cb) => ipcRenderer.on('agent:partial', (_e, text) => cb(text)),
  onTranscript: (cb) => ipcRenderer.on('agent:transcript', (_e, text) => cb(text)),
  onResponse: (cb) => ipcRenderer.on('agent:response', (_e, text) => cb(text)),
  onAudio: (cb) => ipcRenderer.on('agent:audio', (_e, base64) => cb(base64)),
  onError: (cb) => ipcRenderer.on('agent:error', (_e, message) => cb(message)),
  playbackDone: () => ipcRenderer.send('renderer:playback-done'),
});
