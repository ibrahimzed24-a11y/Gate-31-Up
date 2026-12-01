'use strict';
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('g31', {
  openAudio: (forced) => ipcRenderer.invoke('open-audio', forced),
  libInfo: () => ipcRenderer.invoke('lib-info'),
  libSave: (json) => ipcRenderer.invoke('lib-save', json),
  blockedCount: () => ipcRenderer.invoke('blocked-count'),
  analyzerSource: () => ipcRenderer.invoke('analyzer-path'),
});
