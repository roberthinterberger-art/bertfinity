// Bertfinity – sichere Brücke zwischen Oberfläche und Hauptprozess.
const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('bf', {
  pty: {
    create: (opts) => ipcRenderer.invoke('pty:create', opts),
    write: (id, data) => ipcRenderer.send('pty:write', { id, data }),
    resize: (id, cols, rows) => ipcRenderer.send('pty:resize', { id, cols, rows }),
    kill: (id) => ipcRenderer.send('pty:kill', { id }),
    atShell: (id) => ipcRenderer.invoke('pty:atShell', { id }),
    istClaude: (id) => ipcRenderer.invoke('pty:istClaude', { id }),
    onData: (cb) => ipcRenderer.on('pty:data', (_e, m) => cb(m)),
    onExit: (cb) => ipcRenderer.on('pty:exit', (_e, m) => cb(m)),
  },
  fs: {
    isDir: (p) => ipcRenderer.invoke('fs:isDir', p),
    list: (dir) => ipcRenderer.invoke('fs:list', dir),
    tagOrange: (dir) => ipcRenderer.invoke('fs:tagOrange', dir),
    prepareStand: (dir) => ipcRenderer.invoke('stand:prepare', dir),
    existing: (paths) => ipcRenderer.invoke('fs:existing', paths),
  },
  // Dateiliste (dateien.js): nur Dateien im Projektordner des Tabs. size: 'list' | 'big'.
  files: {
    watch: (tab, dir) => ipcRenderer.invoke('files:watch', { tab, dir }),
    unwatch: (tab) => ipcRenderer.invoke('files:unwatch', tab),
    thumb: (tab, file, size) => ipcRenderer.invoke('files:thumb', { tab, file, size }),
    quickLook: (tab, file) => ipcRenderer.invoke('files:quickLook', { tab, file }),
    closeQuickLook: () => ipcRenderer.invoke('files:closeQuickLook'),
    open: (tab, file) => ipcRenderer.invoke('files:open', { tab, file }),
    onChanged: (cb) => ipcRenderer.on('files:changed', (_e, m) => cb(m)),
  },
  // Ziele-Graph (ziele.js): <Projekt>/.bertfinity/ziele.json des Tabs als Text; mtime = schon bekannt.
  ziele: {
    read: (tab, mtime) => ipcRenderer.invoke('ziele:read', { tab, mtime }),
    remove: (tab, id, mtime) => ipcRenderer.invoke('ziele:remove', { tab, id, mtime }),
    undo: (tab) => ipcRenderer.invoke('ziele:undo', { tab }),
  },
  onMenu: (cb) => ipcRenderer.on('menu', (_e, c) => cb(c)),
  // „Über Bertfinity“
  appInfo: () => ipcRenderer.invoke('app:info'),
  openRepo: () => ipcRenderer.invoke('app:openRepo'),
  openSpendenwand: () => ipcRenderer.invoke('app:openSpendenwand'),
  checkUpdates: () => ipcRenderer.invoke('app:checkUpdates'),
  onOpenPath: (cb) => {
    ipcRenderer.on('open-path', (_e, p) => cb(p));
    ipcRenderer.send('app:rendererReady');
  },
  onHook: (cb) => ipcRenderer.on('hook:event', (_e, m) => cb(m)),
  // Startet der Socket für die Statusmeldungen nicht, sagt es die Oberfläche (main.js).
  hookDown: () => ipcRenderer.invoke('app:hookDown'),
  onHookDown: (cb) => ipcRenderer.on('hook:down', () => cb()),
  // macOS-Mitteilungen und Zahl am Dock (mitteilungen.js). kind: fertig | wartet | fehler.
  notify: {
    tab: (tab, kind, name) => ipcRenderer.send('notify:tab', { tab, kind, name }),
    badge: (n) => ipcRenderer.send('notify:badge', n),
    seen: (tab) => ipcRenderer.send('notify:seen', tab),
    onOpen: (cb) => ipcRenderer.on('notify:open', (_e, tab) => cb(tab)),
  },
  transcript: (file, offset) => ipcRenderer.invoke('transcript:read', { file, offset }),
  history: (cwd) => ipcRenderer.invoke('transcript:history', cwd),
  context: (file) => ipcRenderer.invoke('transcript:context', file),
  claudeCmd: () => ipcRenderer.invoke('app:claudeCmd'),
  tasks: {
    list: () => ipcRenderer.invoke('tasks:list'),
    save: (task) => ipcRenderer.invoke('tasks:save', task),
    remove: (id) => ipcRenderer.invoke('tasks:delete', id),
    runNow: (id) => ipcRenderer.invoke('tasks:runNow', id),
    isRunning: (id) => ipcRenderer.invoke('tasks:isRunning', id),
    runningAll: () => ipcRenderer.invoke('tasks:runningAll'),
    stop: (id) => ipcRenderer.invoke('tasks:stop', id),
    onRunning: (cb) => ipcRenderer.on('tasks:running', (_e, ids) => cb(ids)),
    onChanged: (cb) => ipcRenderer.on('tasks:changed', () => cb()),
  },
  // Wissens-Check (fest eingebaute Aufgabe, Einstellung im Agentur-Wissen)
  garten: {
    get: () => ipcRenderer.invoke('garten:get'),
    set: (opts) => ipcRenderer.invoke('garten:set', opts),
    runNow: () => ipcRenderer.invoke('garten:runNow'),
  },
  agents: {
    list: () => ipcRenderer.invoke('agents:list'),
    save: (agent) => ipcRenderer.invoke('agents:save', agent),
    remove: (id) => ipcRenderer.invoke('agents:delete', id),
    setHidden: (id, hidden) => ipcRenderer.invoke('agents:setHidden', { id, hidden }),
    importFiles: () => ipcRenderer.invoke('agents:import'),
    reveal: (id) => ipcRenderer.invoke('agents:reveal', id),
    onChanged: (cb) => ipcRenderer.on('agents:changed', () => cb()),
  },
  inbox: {
    list: () => ipcRenderer.invoke('inbox:list'),
    read: (file) => ipcRenderer.invoke('inbox:read', file),
    remove: (file) => ipcRenderer.invoke('inbox:delete', file),
    lesson: (file, index, apply) => ipcRenderer.invoke('inbox:lesson', { file, index, apply }),
    onChanged: (cb) => ipcRenderer.on('inbox:changed', () => cb()),
  },
  spoz: {
    available: () => ipcRenderer.invoke('spoz:available'),
    reveal: (p) => ipcRenderer.invoke('spoz:reveal', p),
    upload: (paths) => ipcRenderer.invoke('spoz:upload', paths),
    pickUpload: (defaultPath) => ipcRenderer.invoke('dialog:pickUpload', defaultPath),
  },
  skills: { list: (projectDir) => ipcRenderer.invoke('skills:list', projectDir) },
  wissen: {
    list: () => ipcRenderer.invoke('wissen:list'),
    read: (kind, id) => ipcRenderer.invoke('wissen:read', { kind, id }),
    write: (kind, id, text, mtime) => ipcRenderer.invoke('wissen:write', { kind, id, text, mtime }),
    reveal: (kind, id) => ipcRenderer.invoke('wissen:reveal', { kind, id }),
  },
  // Gemeinsamer Ordner fürs Agentur-Wissen (OneDrive, Dropbox, Netzlaufwerk …).
  gemeinsam: {
    orte: () => ipcRenderer.invoke('gemeinsam:orte'),
    pick: (start) => ipcRenderer.invoke('gemeinsam:pick', start),
    save: (settings) => ipcRenderer.invoke('gemeinsam:save', settings),
    reveal: (rel) => ipcRenderer.invoke('gemeinsam:reveal', rel),
  },
  // Kunden (Marken) im Agentur-Wissen. marke.md lesen/schreiben über wissen.read/write('marke', id).
  kunden: {
    list: () => ipcRenderer.invoke('kunden:list'),
    create: (name) => ipcRenderer.invoke('kunden:create', name),
    trash: (id) => ipcRenderer.invoke('kunden:trash', id),
    addFiles: (id, art, paths) => ipcRenderer.invoke('kunden:addFiles', { id, art, paths }),
    trashFile: (id, art, name) => ipcRenderer.invoke('kunden:trashFile', { id, art, name }),
    reveal: (id, art, name) => ipcRenderer.invoke('kunden:reveal', { id, art, name }),
    pickFiles: (art) => ipcRenderer.invoke('kunden:pickFiles', { art }),
    forProject: (project) => ipcRenderer.invoke('kunden:forProject', project),
    setProject: (project, id) => ipcRenderer.invoke('kunden:setProject', { project, id }),
    setTab: (tab, id) => ipcRenderer.invoke('kunden:setTab', { tab, id }),
  },
  // Mit Codex weitermachen und zurück (main/codex.js). name = Dateiname der Übergabe.
  codex: {
    status: () => ipcRenderer.invoke('codex:status'),
    uebergabe: (o) => ipcRenderer.invoke('codex:uebergabe', o),
    weiter: (name) => ipcRenderer.invoke('codex:weiter', name),
    zurueck: (name) => ipcRenderer.invoke('codex:zurueck', name),
  },
  // Blender verbinden (main/blender.js): Connector einrichten und ausschalten.
  blender: {
    status: () => ipcRenderer.invoke('blender:status'),
    install: () => ipcRenderer.invoke('blender:install'),
    aus: () => ipcRenderer.invoke('blender:aus'),
    open: () => ipcRenderer.invoke('blender:open'),
    web: () => ipcRenderer.invoke('blender:web'),
    onChanged: (cb) => ipcRenderer.on('blender:changed', () => cb()),
  },
  // Schnittstelle für Kollegen (main/schnittstelle.js). Antworten: { ok, … } oder { ok: false, grund }.
  schnittstelle: {
    status: () => ipcRenderer.invoke('schnittstelle:status'),
    setAn: (on) => ipcRenderer.invoke('schnittstelle:an', on === true),
    setNetz: (on) => ipcRenderer.invoke('schnittstelle:netz', on === true),
    setTeil: (teil, an) => ipcRenderer.invoke('schnittstelle:teil', { teil, an }),
    zertNeu: () => ipcRenderer.invoke('schnittstelle:zertNeu'),
    personNeu: (name) => ipcRenderer.invoke('schnittstelle:personNeu', name),
    personSchluessel: (id) => ipcRenderer.invoke('schnittstelle:personSchluessel', id),
    personSperren: (id) => ipcRenderer.invoke('schnittstelle:personSperren', id),
    personEntfernen: (id) => ipcRenderer.invoke('schnittstelle:personEntfernen', id),
    kopieren: (text) => ipcRenderer.invoke('schnittstelle:kopieren', text),
    auftrag: (id, aktion, text) => ipcRenderer.invoke('schnittstelle:auftrag', { id, aktion, text }),
    auftragLesen: (id) => ipcRenderer.invoke('schnittstelle:auftragLesen', id),
    aufraeumen: () => ipcRenderer.invoke('schnittstelle:aufraeumen'),
    auftragText: (id) => ipcRenderer.invoke('schnittstelle:auftragText', id),
    vorschlag: (id, uebernehmen) => ipcRenderer.invoke('schnittstelle:vorschlag', { id, uebernehmen }),
    onChanged: (cb) => ipcRenderer.on('schnittstelle:changed', () => cb()),
  },
  // Lightroom Classic verbinden (main/lightroom.js): Einrichtung, Stufe „Ändern“, Ausschalten.
  lightroom: {
    status: () => ipcRenderer.invoke('lightroom:status'),
    install: () => ipcRenderer.invoke('lightroom:install'),
    aus: () => ipcRenderer.invoke('lightroom:aus'),
    setAendern: (on) => ipcRenderer.invoke('lightroom:aendern', on === true),
    setLoeschen: (on) => ipcRenderer.invoke('lightroom:loeschen', on === true),
    pickKatalog: () => ipcRenderer.invoke('lightroom:pickKatalog'),
    revealSicherung: () => ipcRenderer.invoke('lightroom:revealSicherung'),
    revealExport: () => ipcRenderer.invoke('lightroom:revealExport'),
    onChanged: (cb) => ipcRenderer.on('lightroom:changed', () => cb()),
  },
  pickDir: (defaultPath) => ipcRenderer.invoke('dialog:openDir', defaultPath),
  pickFiles: (defaultPath) => ipcRenderer.invoke('dialog:openFiles', defaultPath),
  quit: () => ipcRenderer.send('app:quit'),
  pathForFile: (file) => webUtils.getPathForFile(file),
});
