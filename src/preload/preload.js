// Bertfinity – sichere Brücke zwischen Oberfläche und Hauptprozess.
const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('bf', {
  pty: {
    create: (opts) => ipcRenderer.invoke('pty:create', opts),
    write: (id, data) => ipcRenderer.send('pty:write', { id, data }),
    resize: (id, cols, rows) => ipcRenderer.send('pty:resize', { id, cols, rows }),
    kill: (id) => ipcRenderer.send('pty:kill', { id }),
    onData: (cb) => ipcRenderer.on('pty:data', (_e, m) => cb(m)),
    onExit: (cb) => ipcRenderer.on('pty:exit', (_e, m) => cb(m)),
  },
  fs: {
    isDir: (p) => ipcRenderer.invoke('fs:isDir', p),
    list: (dir) => ipcRenderer.invoke('fs:list', dir),
  },
  onHook: (cb) => ipcRenderer.on('hook:event', (_e, m) => cb(m)),
  claudeCmd: () => ipcRenderer.invoke('app:claudeCmd'),
  skills: { list: (projectDir) => ipcRenderer.invoke('skills:list', projectDir) },
  pathForFile: (file) => webUtils.getPathForFile(file),
});
