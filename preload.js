const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  saveCharacters: (data) => ipcRenderer.invoke('save-characters', data),
  loadCharacters: () => ipcRenderer.invoke('load-characters'),
});
