// The narrow bridge between the page and the main process. Nothing else is exposed.
const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('folio', {
  isDesktop: true,
  platform: process.platform,
  openDialog: () => ipcRenderer.invoke('file:open-dialog'),
  openPath: (p) => ipcRenderer.invoke('file:open-path', p),
  pendingOpen: () => ipcRenderer.invoke('file:pending-open'),
  save: (opts) => ipcRenderer.invoke('file:save', opts),
  exportPdf: (opts) => ipcRenderer.invoke('file:export-pdf', opts),
  print: () => ipcRenderer.invoke('file:print'),
  recent: () => ipcRenderer.invoke('file:recent'),
  reveal: (p) => ipcRenderer.invoke('file:reveal', p),
  writeRecovery: (s) => ipcRenderer.invoke('recovery:write', s),
  readRecovery: () => ipcRenderer.invoke('recovery:read'),
  clearRecovery: () => ipcRenderer.invoke('recovery:clear'),
  confirmClose: (info) => ipcRenderer.invoke('app:confirm-close', info),
  setTitle: (t) => ipcRenderer.invoke('app:set-title', t),
  listVersions: (key) => ipcRenderer.invoke('versions:list', key),
  readVersion: (key, id) => ipcRenderer.invoke('versions:read', key, id),
  saveVersion: (key, entry, data) => ipcRenderer.invoke('versions:save', key, entry, data),
  onMenu: (cb) => { const h = (_e, id) => cb(id); ipcRenderer.on('menu', h); return () => ipcRenderer.off('menu', h) },
  onOpenPath: (cb) => { const h = (_e, p) => cb(p); ipcRenderer.on('open-path', h); return () => ipcRenderer.off('open-path', h) },
  onBeforeClose: (cb) => { const h = () => cb(); ipcRenderer.on('app:before-close', h); return () => ipcRenderer.off('app:before-close', h) },
})
