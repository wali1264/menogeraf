const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desktopInfo', {
  platform: process.platform,
  isElectron: true,
  getZoomPercent: () => ipcRenderer.invoke('desktop-zoom:get'),
  setZoomPercent: (percent) => ipcRenderer.invoke('desktop-zoom:set', percent),
  adjustZoom: (deltaPercent) => ipcRenderer.invoke('desktop-zoom:adjust', deltaPercent),
  resetZoom: () => ipcRenderer.invoke('desktop-zoom:reset'),
  onZoomChanged: (callback) => {
    const listener = (_event, percent) => callback(percent);
    ipcRenderer.on('desktop-zoom:changed', listener);
    return () => ipcRenderer.removeListener('desktop-zoom:changed', listener);
  },
});

