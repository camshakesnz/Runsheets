'use strict';
const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('runsheet', {
  getState: () => ipcRenderer.invoke('get-state'),
  onState: cb => ipcRenderer.on('app-state', (e, st) => cb(st)),
  onMenu: cb => ipcRenderer.on('menu', (e, what) => cb(what)),
  command: (cmd, arg) => ipcRenderer.invoke('command', cmd, arg),
  openFileDialog: () => ipcRenderer.invoke('open-file-dialog'),
  openFile: p => ipcRenderer.invoke('open-file', p),
  openGoogle: link => ipcRenderer.invoke('open-google', link),
  chooseSheet: name => ipcRenderer.invoke('choose-sheet', name),
  setRoles: roles => ipcRenderer.invoke('set-roles', roles),
  saveSettings: patch => ipcRenderer.invoke('save-settings', patch),
  variableNames: () => ipcRenderer.invoke('variable-names'),
  showTemplate: () => ipcRenderer.invoke('show-template'),
  openApiHelp: () => ipcRenderer.invoke('open-api-help'),
  setCueLink: (itemId, refs) => ipcRenderer.invoke('set-cue-link', itemId, refs),
  clearCueLinks: () => ipcRenderer.invoke('clear-cue-links'),
  openUrl: url => ipcRenderer.invoke('open-url', url),
  // Drag-and-drop: get the real path of a dropped file
  pathForFile: file => (webUtils && webUtils.getPathForFile ? webUtils.getPathForFile(file) : file.path),
  platform: process.platform
});
