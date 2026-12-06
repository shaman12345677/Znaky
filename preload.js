const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  saveCharacters: (data) => ipcRenderer.send('save-characters', data),
  loadCharacters: () => ipcRenderer.invoke('load-characters')
});
