const { contextBridge } = require('electron');

contextBridge.exposeInMainWorld('zedcomDesktop', {
  isDesktop: true,
  platform: process.platform,
});
