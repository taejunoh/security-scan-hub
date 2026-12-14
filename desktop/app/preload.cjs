'use strict';
const { contextBridge, ipcRenderer, webUtils } = require('electron');

if (process.isMainFrame) {
  const invoke = (method, requiresGesture = false) => (...args) => {
    if (requiresGesture && !navigator.userActivation.isActive) return Promise.resolve({ error: { code: 'forbidden' } });
    return ipcRenderer.invoke(`sec-hub:${method}`, ...args);
  };
  // Only a native drop can provide a path. Never accept paths from page scripts.
  let dropped;
  window.addEventListener('dragover', event => event.preventDefault());
  window.addEventListener('drop', event => {
    event.preventDefault();
    if (!event.isTrusted || !event.target.closest?.('#desktop-drop-zone')) return;
    const items = event.dataTransfer.items;
    if (items.length !== 1 || !items[0].webkitGetAsEntry()?.isDirectory) return;
    dropped = webUtils.getPathForFile(items[0].getAsFile());
    setTimeout(() => { dropped = undefined; }, 0);
  }, true);
  contextBridge.exposeInMainWorld('secHubDesktop', Object.freeze({
    getState: invoke('getState'),
    chooseDroppedFolder: () => {
      const folder = dropped;
      dropped = undefined;
      return folder ? ipcRenderer.invoke('sec-hub:dropFolder', folder) : Promise.resolve({ error: { code: 'target_unavailable' } });
    },
    chooseFolder: invoke('chooseFolder', true),
    chooseDemo: invoke('chooseDemo', true),
    chooseConfig: invoke('chooseConfig', true),
    chooseNode: invoke('chooseNode', true),
    startScan: invoke('startScan', true),
    getJob: invoke('getJob'),
    cancelScan: invoke('cancelScan'),
    refreshResults: invoke('refreshResults'),
    openSetup: invoke('openSetup', true),
  }));
}
