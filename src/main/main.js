// Bertfinity – Hauptprozess: Fenster, Terminal-Prozesse (PTY), IPC.
const { app, BrowserWindow, ipcMain, shell, Menu, dialog, nativeImage, clipboard } = require('electron');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const net = require('node:net');
const pty = require('node-pty');

// Entwicklungsversion bekommt eigene Daten und eigene Zeitpläne, damit sie der
// installierten App nicht in die Quere kommt.
if (!app.isPackaged) app.setPath('userData', path.join(app.getPath('appData'), 'Bertfinity Dev'));

// Bertfinity-Plugin (Agenten, Rat, Statusmeldungen). Nur in Bertfinity geladen.
const PLUGIN_DIR = app.isPackaged
  ? path.join(process.resourcesPath, 'bertfinity-plugin')
  : path.join(__dirname, '..', '..', 'resources', 'bertfinity-plugin');
// Im privaten Temp-Ordner des Nutzers (nicht im gemeinsamen /tmp).
// Kurzer Name: macOS erlaubt für Unix-Sockets nur ~104 Zeichen.
const SOCK = path.join(os.tmpdir(), `bertfinity-${process.pid}.sock`);
const shq = (p) => `'${p.replace(/'/g, `'\\''`)}'`;
const DATA_DIR = process.env.BF_DATA_DIR || app.getPath('userData');

let win;
// Eigene Agenten und Rat „Mein Team“: zweites Plugin im Datenordner.
const team = require('./agents')({ ipcMain, dialog, shell, getWin: () => win, dataDir: DATA_DIR });
// Agentur-Wissen (Handbuch, Notizen je Agent, Auftragsmappen, Kunden) im Datenordner.
const wissen = require('./wissen')({ ipcMain, shell, dialog, getWin: () => win, dataDir: DATA_DIR, team });
// Rückfragen von Claude (Menü „Bertfinity“): Einstellungsdatei für `claude` in den Tabs.
const rueckfragen = require('./rueckfragen')({ dataDir: DATA_DIR, pluginDir: PLUGIN_DIR });
// Mit Codex (OpenAI) weitermachen, wenn Claudes Limit erreicht ist: Übergabe, Limit, Rückweg. Siehe codex.js.
require('./codex')({ ipcMain, dataDir: DATA_DIR, wissen, team, pluginDir: PLUGIN_DIR, version: app.getVersion() });
// Blender verbinden (Menü „Bertfinity“): offizieller Connector von Blender Lab, freiwillig. Siehe blender.js.
const blender = require('./blender')({
  dataDir: DATA_DIR,
  resDir: app.isPackaged ? process.resourcesPath : path.join(__dirname, '..', '..', 'resources'),
  shell,
  onChange: () => { lightroom.refreshMcp(); rueckfragen.refresh(); send('blender:changed'); },
});
// Lightroom Classic verbinden (Menü „Bertfinity“): Plugin, Stufen, Sicherung, MCP für claude. Siehe lightroom.js.
const lightroom = require('./lightroom')({
  dataDir: DATA_DIR,
  resDir: app.isPackaged ? process.resourcesPath : path.join(__dirname, '..', '..', 'resources'),
  keineMcp: path.join(PLUGIN_DIR, 'keine-mcp.json'),
  extraServers: () => blender.servers(),
  shell,
  onChange: () => { rueckfragen.refresh(); send('lightroom:changed'); },
  onRepaired: () => {
    send('lightroom:changed');
    if (win && !win.isDestroyed()) {
      dialog.showMessageBox(win, {
        type: 'warning',
        message: 'Die Lightroom-Anbindung wurde von außen verändert',
        detail: 'Bertfinity hat das Plugin „Bertfinity Fotobrücke“ und seine Einstellung wiederhergestellt. '
          + 'Bitte beende Lightroom Classic und starte es neu, damit wieder die geprüfte Fassung läuft. '
          + 'Hat Claude das versucht, sag ihm, dass es das nicht darf.',
      });
    }
  },
});
rueckfragen.setExtra(() => {
  const teile = [lightroom.permissions(), blender.permissions()].filter(Boolean);
  return teile.length ? { allow: teile.flatMap((t) => t.allow), deny: teile.flatMap((t) => t.deny) } : null;
});
// Eigene Agenten geändert (auch von Kollegen im geteilten Ordner): Leiste neu laden.
team.onChange(() => { try { win?.webContents.send('agents:changed'); } catch { /* Fenster zu */ } });

// Updates von GitHub (Releases), wie in Spozfinder. Siehe updater.js.
const updater = require('./updater')({
  dataDir: DATA_DIR,
  getWin: () => win,
  quit: () => {
    allowQuit = true;
    for (const { proc } of sessions.values()) proc.kill();
    app.quit();
  },
});

// Mitteilungen und Zahl am Dock-Symbol (Menü „Bertfinity“ > „Mitteilungen“). Siehe mitteilungen.js.
const mitteilungen = require('./mitteilungen')({ ipcMain, dataDir: DATA_DIR, getWin: () => win, send: (c, p) => send(c, p) });

// Dateiliste: Vorschaubilder, Quick Look, Öffnen, Projektordner beobachten (nur im Projekt des Tabs).
const tabCwd = new Map(); // Tab -> { dir, id }: Ordner, in dem main die laufende Shell des Tabs gestartet hat
const dateien = require('./dateien')({ ipcMain, shell, dialog, nativeImage, getWin: () => win, send: (c, p) => send(c, p), tabCwd: (t) => tabCwd.get(t)?.dir });
app.on('will-quit', () => dateien.stopAll());

const sessions = new Map(); // id -> { proc }
let nextId = 1;

function createWindow() {
  win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 960,
    minHeight: 600,
    title: 'Bertfinity',
    backgroundColor: '#0d0e10',
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 14, y: 37 },
    show: !process.env.BF_SNAPSHOT, // Testläufe ohne Fokus-Klau
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload', 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));

  // Entwickler-Hilfe: BF_SNAPSHOT=/pfad.png speichert nach dem Start ein Bild und beendet.
  if (process.env.BF_SNAPSHOT) {
    win.showInactive();
    win.webContents.once('did-finish-load', () => setTimeout(async () => {
      if (process.env.BF_SNAPSHOT_JS && !app.isPackaged) await win.webContents.executeJavaScript(process.env.BF_SNAPSHOT_JS);
      await new Promise((r) => setTimeout(r, 300));
      const img = await win.webContents.capturePage();
      fs.writeFileSync(process.env.BF_SNAPSHOT, img.toPNG());
      app.quit();
    }, Number(process.env.BF_SNAPSHOT_DELAY || 3500)));
  }

  // Links aus dem Terminal im Standardbrowser öffnen, nie im App-Fenster.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e) => e.preventDefault());

  // Schließen/Beenden: erst fragen, falls in einem Tab noch gearbeitet wird.
  win.on('close', (e) => {
    if (allowQuit) return;
    e.preventDefault();
    send('menu', 'request-quit');
  });
}

// Ordner/Dateien von außen öffnen (z. B. Spozfinder: „Claude Code in Bertfinity“ oder
// `open -a Bertfinity <pfad>`). macOS meldet sie per „open-file“ – auch schon vor dem Start.
const pendingOpen = [];
let rendererReady = false;
function openPath(p) {
  if (!p || !path.isAbsolute(p) || !fs.existsSync(p)) return;
  if (rendererReady && win && !win.isDestroyed()) {
    send('open-path', p);
    if (win.isMinimized()) win.restore();
    win.show();
    app.focus({ steal: true });
  } else {
    pendingOpen.push(p);
  }
}
app.on('open-file', (e, p) => { e.preventDefault(); openPath(p); });
ipcMain.on('app:rendererReady', () => {
  rendererReady = true;
  for (const p of pendingOpen.splice(0)) openPath(p);
});

let allowQuit = !!process.env.BF_SNAPSHOT;
ipcMain.on('app:quit', () => { allowQuit = true; app.quit(); });

ipcMain.handle('dialog:openDir', async (_e, defaultPath) => {
  const r = await dialog.showOpenDialog(win, {
    title: 'Projektordner wählen',
    defaultPath: defaultPath || os.homedir(),
    properties: ['openDirectory', 'createDirectory'],
  });
  return r.canceled ? null : r.filePaths[0];
});

ipcMain.handle('dialog:openFiles', async (_e, defaultPath) => {
  const r = await dialog.showOpenDialog(win, {
    title: 'Dateien anhängen',
    defaultPath: defaultPath || os.homedir(),
    properties: ['openFile', 'multiSelections'],
  });
  return r.canceled ? [] : r.filePaths;
});

function send(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

// Variablen einer umgebenden Claude-Sitzung nicht an neue Shells vererben,
// sonst hielte sich claude in Bertfinity für eine Unter-Sitzung.
function cleanEnv() {
  const env = { ...process.env };
  for (const k of Object.keys(env)) {
    if (/^(CLAUDE|BERTFINITY|BF_|ELECTRON_RUN_AS_NODE)/.test(k)) delete env[k];
  }
  return env;
}

ipcMain.handle('pty:create', (_e, { cols, rows, cwd, tab }) => {
  const id = nextId++;
  const shellPath = process.env.SHELL || '/bin/zsh';
  const startDir = cwd && fs.existsSync(cwd) ? cwd : os.homedir();
  const proc = pty.spawn(shellPath, ['-l'], {
    name: 'xterm-256color',
    cols: cols || 120,
    rows: rows || 32,
    cwd: startDir,
    env: {
      ...cleanEnv(),
      TERM: 'xterm-256color',
      COLORTERM: 'truecolor',
      TERM_PROGRAM: 'Bertfinity',
      BERTFINITY: '1',
      BASH_SILENCE_DEPRECATION_WARNING: '1',
      BERTFINITY_SOCK: SOCK,
      BERTFINITY_TAB: tab || '',
      BERTFINITY_NODE: process.execPath, // Node der App für die Statusmeldungen
      BERTFINITY_PLUGIN: PLUGIN_DIR,
      BERTFINITY_TEAM: team.teamDir,
      BERTFINITY_AGENTUR: wissen.dir,
      BERTFINITY_SETTINGS: rueckfragen.settingsPath(),
      BERTFINITY_MCP: lightroom.mcpPath(), // MCP-Server für claude (keine-mcp.json, solange Lightroom und Blender aus sind)
      BERTFINITY_BLENDER: blender.statusFile(), // Stand des Blender-Connectors für den Hook wissen.mjs
      BERTFINITY_LR: lightroom.statusFile(), // Stand der Lightroom-Anbindung für den Hook wissen.mjs
      ...(isZsh ? { ZDOTDIR: path.join(RES_DIR, 'zsh'), BERTFINITY_USER_ZDOTDIR: process.env.ZDOTDIR || '' } : {}),
      // bash: `claude` lädt in Bertfinity automatisch beide Plugins (und den Lightroom-MCP, falls an).
      // --mcp-config nimmt mehrere Werte: darum vor --settings, damit ein Prompt danach nicht verschluckt wird.
      'BASH_FUNC_claude%%': '() {  local m="$BERTFINITY_MCP"; [[ -n "$m" && -f "$m" ]] || m="$BERTFINITY_PLUGIN/keine-mcp.json"; command claude --plugin-dir "$BERTFINITY_PLUGIN" --plugin-dir "$BERTFINITY_TEAM" --mcp-config "$m" --settings "${BERTFINITY_SETTINGS:-$BERTFINITY_PLUGIN/statusline-settings.json}" "$@"; }',
    },
  });
  proc.onData((data) => send('pty:data', { id, data }));
  if (typeof tab === 'string' && /^t\d{1,6}$/.test(tab)) tabCwd.set(tab, { dir: startDir, id });
  proc.onExit(({ exitCode }) => {
    sessions.delete(id);
    for (const [t, v] of tabCwd) if (v.id === id) tabCwd.delete(t); // Shell zu (Tab geschlossen): vergessen
    send('pty:exit', { id, exitCode });
  });
  sessions.set(id, { proc });
  return id;
});

ipcMain.on('pty:write', (_e, { id, data }) => sessions.get(id)?.proc.write(data));
ipcMain.on('pty:resize', (_e, { id, cols, rows }) => {
  try { sessions.get(id)?.proc.resize(cols, rows); } catch { /* Prozess schon beendet */ }
});
// Läuft im Vordergrund gerade die Shell selbst (also kein Programm wie claude)?
ipcMain.handle('pty:atShell', (_e, { id }) => {
  const name = path.basename(process.env.SHELL || '/bin/zsh');
  const fg = sessions.get(id)?.proc.process || '';
  return path.basename(fg).replace(/^-/, '') === name;
});
// Strenger, nur für „In Claude öffnen“ bei Aufträgen von Kollegen: Läuft vorn nachweislich Claude?
ipcMain.handle('pty:istClaude', (_e, { id }) => require('./vordergrund').istClaude(sessions.get(id)?.proc.pid));
ipcMain.handle('transcript:read', (_e, { file, offset }) => require('./transcript').read(file, offset));
ipcMain.handle('transcript:history', (_e, cwd) => require('./transcript').history(cwd));
ipcMain.handle('transcript:context', (_e, file) => require('./transcript').context(file));
ipcMain.on('pty:kill', (_e, { id }) => sessions.get(id)?.proc.kill());

// ---------- Statusmeldungen von Claude Code (Hooks) ----------
// Startet der Socket nicht, läuft das Terminal normal weiter; die Oberfläche zeigt einen Hinweis.
let hookDown = false;
ipcMain.handle('app:hookDown', () => hookDown);
function startHookServer() {
  try { fs.unlinkSync(SOCK); } catch { /* gab es nicht */ }
  const server = net.createServer((c) => {
    let buf = '';
    c.setEncoding('utf8');
    // Ein Hook-Ereignis ist klein; mehr als 256 KB je Verbindung ist kaputt oder Absicht.
    c.on('data', (d) => { buf += d; if (buf.length > 256 * 1024) { buf = ''; c.destroy(); } });
    c.on('end', () => {
      for (const line of buf.split('\n')) {
        if (!line.trim()) continue;
        try { send('hook:event', JSON.parse(line)); } catch { /* kaputte Zeile ignorieren */ }
      }
    });
    c.on('error', () => {});
  });
  server.on('error', (err) => {
    console.error('Bertfinity: Statusmeldungen nicht verfügbar:', err.message);
    hookDown = true;
    send('hook:down');
  });
  server.listen(SOCK, () => { try { fs.chmodSync(SOCK, 0o600); } catch { /* egal */ } });
  app.on('will-quit', () => { server.close(); try { fs.unlinkSync(SOCK); } catch {} });
}

const isBash = /bash$/.test(process.env.SHELL || '');
const isZsh = /zsh$/.test(process.env.SHELL || '/bin/zsh');
ipcMain.handle('app:claudeCmd', () => (isBash || isZsh ? 'claude' : `claude --plugin-dir ${shq(PLUGIN_DIR)} --plugin-dir ${shq(team.teamDir)} --mcp-config ${shq(lightroom.mcpPath())} --settings ${shq(rueckfragen.settingsPath())}`));

// ---------- Blender verbinden (Einrichtung in renderer/blender.js) ----------
ipcMain.handle('blender:status', () => blender.status());
ipcMain.handle('blender:install', () => blender.install());
ipcMain.handle('blender:aus', () => blender.ausschalten());
ipcMain.handle('blender:open', () => blender.openBlender());
ipcMain.handle('blender:web', () => shell.openExternal('https://www.blender.org/download/'));

// ---------- Lightroom Classic verbinden (Einrichtung in renderer/lightroom.js) ----------
ipcMain.handle('lightroom:status', () => lightroom.status());
ipcMain.handle('lightroom:install', () => lightroom.install());
ipcMain.handle('lightroom:aus', () => lightroom.ausschalten());
ipcMain.handle('lightroom:aendern', (_e, on) => lightroom.setAendern(on === true));
ipcMain.handle('lightroom:loeschen', (_e, on) => lightroom.setLoeschen(on === true));
ipcMain.handle('lightroom:pickKatalog', async () => {
  const r = await dialog.showOpenDialog(win, {
    title: 'Lightroom-Katalog wählen',
    defaultPath: path.join(os.homedir(), 'Pictures', 'Lightroom'),
    properties: ['openFile'],
    filters: [{ name: 'Lightroom-Katalog', extensions: ['lrcat'] }],
  });
  return r.canceled ? false : lightroom.setKatalog(r.filePaths[0]);
});
ipcMain.handle('lightroom:revealSicherung', () => lightroom.revealSicherung());
ipcMain.handle('lightroom:revealExport', () => lightroom.revealExport());

ipcMain.handle('fs:isDir', (_e, p) => {
  try { return fs.statSync(p).isDirectory(); } catch { return false; }
});

ipcMain.handle('fs:tagOrange', (_e, dir) => require('./fintag').tagOrange(dir));

// ---------- Projektstand im Projektordner ----------
// „Stand merken“ lässt Claude den Projektstand auch in <Projekt>/.bertfinity/stand.md anhängen.
// So hat ihn jeder, der den Ordner hat (Cloud, zweiter Mac). Der Hook wissen.mjs gibt ihn beim Start mit.
// .bertfinity/.gitignore („*“) hält den Ordner aus Git heraus, Spozfinder lädt ihn nie hoch.
// Nicht im Benutzerordner selbst oder darüber: Dort gehört kein Projektstand hin.
const userName = (() => {
  try { return require('node:child_process').execFileSync('/usr/bin/id', ['-F'], { encoding: 'utf8', timeout: 2000 }).trim() || os.userInfo().username; }
  catch { try { return os.userInfo().username; } catch { return ''; } }
})();
ipcMain.handle('stand:prepare', (_e, dir) => {
  try {
    if (typeof dir !== 'string' || !path.isAbsolute(dir)) return null;
    const root = path.resolve(dir);
    const home = os.homedir();
    if (root === home || home.startsWith(root + path.sep) || root === path.sep) return null;
    if (!fs.statSync(root).isDirectory()) return null;
    const d = path.join(root, '.bertfinity');
    fs.mkdirSync(d, { recursive: true });
    const once = (f, text) => { try { fs.writeFileSync(path.join(d, f), text, { flag: 'wx' }); } catch { /* gibt es schon */ } };
    once('.gitignore', '# Von Bertfinity: Projektstand nicht in Git und nicht ins Repo.\n*\n');
    once('stand.md', `# Projektstand: ${path.basename(root)}\n\n`
      + 'Von Bertfinity („Stand merken“). Neue Einträge kommen unten dazu, mit Datum und Namen.\n'
      + 'Nur Dinge zum Projekt, nichts Persönliches. Diesen Ordner nicht auf einen Webserver hochladen.\n');
    return { file: path.join(d, 'stand.md'), name: userName };
  } catch { return null; }
});

// ---------- Spozfinder (Dateimanager) ----------
// Bertfinity schickt nur Pfade über die Adresse spozfinder://. Server-Zugänge und Passwörter
// bleiben in Spozfinder, und das Hochladen bestätigt der Nutzer immer dort.
const hasSpozfinder = () => !!app.getApplicationNameForProtocol('spozfinder://');
function usablePath(p) {
  if (typeof p !== 'string' || /[\0\r\n]/.test(p)) return null;
  if (p.startsWith('~/')) p = path.join(os.homedir(), p.slice(2));
  if (!path.isAbsolute(p)) return null;
  p = path.resolve(p);
  return fs.existsSync(p) ? p : null;
}
ipcMain.handle('spoz:available', () => hasSpozfinder());
ipcMain.handle('spoz:reveal', async (_e, p) => {
  const target = usablePath(p);
  if (!target) return false;
  if (hasSpozfinder()) {
    try { await shell.openExternal(`spozfinder://reveal?path=${encodeURIComponent(target)}`); return true; } catch {}
  }
  shell.showItemInFolder(target); // ohne Spozfinder: im Finder zeigen
  return true;
});
ipcMain.handle('spoz:upload', async (_e, paths) => {
  if (!hasSpozfinder()) return { ok: false, reason: 'missing' };
  const list = [...new Set((Array.isArray(paths) ? paths : []).map(usablePath).filter(Boolean))].slice(0, 500);
  if (!list.length) return { ok: false, reason: 'empty' };
  try {
    await shell.openExternal(`spozfinder://upload?${list.map((p) => `path=${encodeURIComponent(p)}`).join('&')}`);
    return { ok: true };
  } catch { return { ok: false, reason: 'failed' }; }
});
ipcMain.handle('dialog:pickUpload', async (_e, defaultPath) => {
  const r = await dialog.showOpenDialog(win, {
    title: 'Was soll auf den Server?',
    message: 'Dateien oder Ordner wählen. Server und Zielordner wählst du danach in Spozfinder.',
    buttonLabel: 'Weiter in Spozfinder',
    defaultPath: defaultPath || os.homedir(),
    properties: ['openFile', 'openDirectory', 'multiSelections'],
  });
  return r.canceled ? [] : r.filePaths;
});
// Welche der Pfade gibt es? (für anklickbare Dateinamen im Ausgabefeld)
ipcMain.handle('fs:existing', (_e, paths) =>
  (Array.isArray(paths) ? paths.slice(0, 300) : []).filter((p) => usablePath(p)));

ipcMain.handle('fs:list', (_e, dir) => {
  if (typeof dir !== 'string' || !path.isAbsolute(dir)) return [];
  try {
    return fs.readdirSync(dir, { withFileTypes: true })
      .filter((d) => !d.name.startsWith('.') && d.name !== 'node_modules')
      .map((d) => ({ name: d.name, path: path.join(dir, d.name), dir: d.isDirectory() && !/\.(pages|numbers|key)$/i.test(d.name) })) // iWork-Pakete wie Dateien
      .sort((a, b) => (b.dir - a.dir) || a.name.localeCompare(b.name, 'de'));
  } catch { return []; }
});

// Skills einsammeln: eigene (~/.claude/skills) und aus installierten Plugins.
function readFrontmatter(file) {
  try {
    const txt = fs.readFileSync(file, 'utf8');
    const m = txt.match(/^---\r?\n([\s\S]*?)\r?\n---/);
    if (!m) return {};
    const out = {};
    const lines = m[1].split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const kv = lines[i].match(/^(name|description):\s*(.*)$/);
      if (!kv) continue;
      let val = kv[2].trim();
      if (/^[>|][-+]?$/.test(val) || val === '') {
        const parts = [];
        while (i + 1 < lines.length && /^\s+\S/.test(lines[i + 1])) parts.push(lines[++i].trim());
        val = parts.join(' ');
      }
      out[kv[1]] = val.replace(/^["']|["']$/g, '').trim();
    }
    return out;
  } catch { return {}; }
}

function skillsIn(dir, source, prefix = '') {
  let entries = [];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return []; }
  const out = [];
  for (const e of entries) {
    const skillFile = path.join(dir, e.name, 'SKILL.md');
    if (!fs.existsSync(skillFile)) continue;
    const fm = readFrontmatter(skillFile);
    const name = fm.name || e.name;
    out.push({ name, command: prefix ? `${prefix}:${name}` : name, description: fm.description || '', source });
  }
  return out;
}

ipcMain.handle('skills:list', (_e, projectDir) => {
  const home = os.homedir();
  const own = skillsIn(path.join(home, '.claude', 'skills'), 'Eigene');
  const ownNames = new Set(own.map((s) => s.name));
  const list = [
    // Mitgelieferte Skills nicht doppelt zeigen, wenn der Nutzer sie selbst hat.
    ...skillsIn(path.join(PLUGIN_DIR, 'skills'), 'Bertfinity', 'bertfinity').filter((s) => !ownNames.has(s.name)),
    ...skillsIn(path.join(team.teamDir, 'skills'), 'Bertfinity', 'mein-team'),
    ...own,
  ];
  let enabled = {};
  try { enabled = JSON.parse(fs.readFileSync(path.join(home, '.claude', 'settings.json'), 'utf8')).enabledPlugins || {}; } catch { /* keine */ }
  try {
    const reg = JSON.parse(fs.readFileSync(path.join(home, '.claude', 'plugins', 'installed_plugins.json'), 'utf8'));
    for (const [key, installs] of Object.entries(reg.plugins || {})) {
      if (enabled[key] === false) continue; // abgeschaltete Plugins nicht anzeigen
      const plugin = key.split('@')[0];
      for (const inst of installs) list.push(...skillsIn(path.join(inst.installPath, 'skills'), plugin, plugin));
    }
  } catch { /* keine Plugins */ }
  if (projectDir) list.push(...skillsIn(path.join(projectDir, '.claude', 'skills'), 'Projekt'));
  return list;
});

const RES_DIR = app.isPackaged ? process.resourcesPath : path.join(__dirname, '..', '..', 'resources');
const tasks = require('./tasks')({
  ipcMain,
  dataDir: DATA_DIR,
  pluginDir: PLUGIN_DIR,
  team,
  agenturDir: wissen.dir,
  wissen,
  runnerPath: path.join(RES_DIR, 'runner', 'run-task.mjs'),
  send,
  labelPrefix: app.isPackaged ? 'com.bertfinity.task.' : 'com.bertfinity.dev.task.',
});

// Schnittstelle für Kollegen (Menü „Bertfinity“): Wissen lesen und Auftragsliste per MCP, freiwillig. Siehe schnittstelle.js.
const schnittstelle = require('./schnittstelle')({
  ipcMain, dataDir: DATA_DIR, team, wissen, shell, clipboard, send, lehreAblegen: tasks.lehreAblegen, version: app.getVersion(),
});
app.on('will-quit', () => schnittstelle.stop());

// „Über Bertfinity“: Angaben für das Fenster in about.js. Die GitHub-Adresse ist fest.
ipcMain.handle('app:info', () => ({
  version: app.getVersion(),
  electron: process.versions.electron,
  macos: process.getSystemVersion(),
  packaged: app.isPackaged,
}));
ipcMain.handle('app:openRepo', () => shell.openExternal('https://github.com/roberthinterberger-art/bertfinity'));
// Spendenwand: Beitrag in den GitHub-Discussions, in dem Nutzer schreiben, wofür sie gespendet haben (Geld geht nie an uns).
ipcMain.handle('app:openSpendenwand', () => shell.openExternal('https://github.com/roberthinterberger-art/bertfinity/discussions/1'));
ipcMain.handle('app:checkUpdates', () => { if (app.isPackaged) updater.checkNow(); return app.isPackaged; });

function setMitteilung(key, value) {
  if (!mitteilungen.set(key, value)) dialog.showMessageBox(win, { type: 'warning', message: 'Die Einstellung konnte nicht gespeichert werden.', detail: 'Ist der Datenordner von Bertfinity beschreibbar?' });
  buildMenu(); // Häkchen auf den gespeicherten Stand
}

function setRueckfragen(m) {
  if (rueckfragen.setModus(m)) return;
  buildMenu(); // Häkchen zurück auf die vorige Wahl
  dialog.showMessageBox(win, { type: 'warning', message: 'Die Einstellung konnte nicht gespeichert werden.', detail: 'Es bleibt bei der vorigen Wahl. Ist der Datenordner von Bertfinity beschreibbar?' });
}

// Menü: Standard-Bearbeiten (Kopieren/Einfügen im Terminal) plus Tabs.
function buildMenu() {
  const cmd = (c) => () => send('menu', c);
  const tabKeys = Array.from({ length: 9 }, (_, i) => ({ label: `Tab ${i + 1}`, accelerator: `CmdOrCtrl+${i + 1}`, click: cmd(`tab-${i + 1}`), visible: false }));
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    {
      role: 'appMenu',
      submenu: [
        { label: 'Über Bertfinity', click: cmd('about') },
        { label: 'Bertfinity updaten …', click: () => updater.checkNow(), enabled: app.isPackaged },
        { label: 'Automatisch nach Updates suchen', type: 'checkbox', checked: updater.enabled(), enabled: app.isPackaged, click: (item) => updater.setEnabled(item.checked) },
        { type: 'separator' },
        {
          label: 'Rückfragen von Claude',
          submenu: [
            { label: 'Automatisch entscheiden (wie Claude eingestellt ist)', type: 'radio', checked: rueckfragen.modus() === 'auto', click: () => setRueckfragen('auto') },
            { label: 'Bei heiklen Befehlen fragen', type: 'radio', checked: rueckfragen.modus() === 'heikel', click: () => setRueckfragen('heikel') },
            { label: 'Bei Befehlen fragen (Dateien ändern und Lesen ohne Frage)', type: 'radio', checked: rueckfragen.modus() === 'befehle', click: () => setRueckfragen('befehle') },
            { type: 'separator' },
            { label: 'Gilt ab dem nächsten Start von Claude im Tab', enabled: false },
          ],
        },
        { label: 'Lightroom Classic verbinden …', click: cmd('lightroom') },
        { label: 'Blender verbinden …', click: cmd('blender') },
        { label: 'Schnittstelle für Kollegen …', click: cmd('schnittstelle') },
        {
          label: 'Mitteilungen',
          submenu: [
            { label: 'Mitteilung, wenn Claude fertig ist oder wartet', type: 'checkbox', checked: mitteilungen.prefs().mitteilungen, click: (item) => setMitteilung('mitteilungen', item.checked) },
            { label: 'Ton bei Mitteilungen', type: 'checkbox', checked: mitteilungen.prefs().ton, enabled: mitteilungen.prefs().mitteilungen, click: (item) => setMitteilung('ton', item.checked) },
            { label: 'Zahl am Dock-Symbol', type: 'checkbox', checked: mitteilungen.prefs().dock, click: (item) => setMitteilung('dock', item.checked) },
            { type: 'separator' },
            { label: 'Nur, wenn Bertfinity nicht vorn liegt', enabled: false },
          ],
        },
        { type: 'separator' },
        { role: 'services' },
        { type: 'separator' },
        { role: 'hide' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        { role: 'quit' },
      ],
    },
    {
      label: 'Ablage',
      submenu: [
        { label: 'Neuer Tab', accelerator: 'CmdOrCtrl+T', click: cmd('new-tab') },
        { label: 'Tab schließen', accelerator: 'CmdOrCtrl+W', click: cmd('close-tab') },
        { type: 'separator' },
        { label: 'Nächster Tab', accelerator: 'CmdOrCtrl+Shift+]', click: cmd('next-tab') },
        { label: 'Vorheriger Tab', accelerator: 'CmdOrCtrl+Shift+[', click: cmd('prev-tab') },
        ...tabKeys,
      ],
    },
    { role: 'editMenu' },
    {
      label: 'Darstellung',
      submenu: [{ role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' }, { role: 'togglefullscreen' }, ...(app.isPackaged ? [] : [{ role: 'toggleDevTools' }])],
    },
    { role: 'windowMenu' },
    {
      role: 'help',
      label: 'Hilfe',
      submenu: [
        { label: 'Bertfinity-Hilfe', accelerator: 'CmdOrCtrl+?', click: cmd('help') },
        { label: 'Rundgang starten', click: cmd('tour') },
      ],
    },
  ]));
}

app.whenReady().then(() => {
  if (!app.isPackaged) app.dock?.setIcon(path.join(__dirname, '..', '..', 'build', 'icon.png'));
  buildMenu();
  startHookServer();
  createWindow();
  schnittstelle.init();
  tasks.ready.then(({ claude, tempLocation }) => {
    if (process.env.BF_SNAPSHOT || !win || win.isDestroyed()) return;
    const note = (message, detail) => dialog.showMessageBox(win, { type: 'info', message, detail });
    const hinweis = !tempLocation || process.env.BF_UPDATE_AUTOINSTALL === '1' ? Promise.resolve() : note('Bitte Bertfinity in den Ordner „Programme“ ziehen', 'Beende Bertfinity, zieh es in den Ordner „Programme“ und starte es von dort. Sonst funktionieren die geplanten Aufgaben nicht.\n\nGibt es eine neuere Version, kann auch Menü „Bertfinity“ > „Bertfinity updaten …“ sie dorthin legen.');
    if (!claude) note('Claude Code wurde nicht gefunden', 'Bertfinity braucht Claude Code. Installiere es, melde dich einmal im Terminal mit „claude“ an und starte Bertfinity dann neu.\n\nAnleitung: https://code.claude.com/docs');
    // Einmal am Tag bei GitHub nach einer neuen Version fragen (abschaltbar im App-Menü).
    // Auch außerhalb von „Programme“: Das Update legt die neue App dann dorthin.
    hinweis.then(() => setTimeout(() => updater.checkIfDue(), 4000));
  });
});
app.on('window-all-closed', () => {
  for (const { proc } of sessions.values()) proc.kill();
  app.quit();
});
