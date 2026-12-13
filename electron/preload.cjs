// Secure preload bridge for desktop builds (contextIsolation: true)
const { contextBridge } = require('electron');

contextBridge.exposeInMainWorld('__MOL_DESKTOP__', {
  platform: process.platform,
  versions: {
    electron: process.versions.electron,
    chrome: process.versions.chrome,
  },
});
