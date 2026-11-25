// Bertfinity – Hauptprozess: Fenster, Terminal-Prozesse (PTY), IPC.
const { app, BrowserWindow, ipcMain, shell } = require('electron');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const pty = require('node-pty');

const sessions = new Map(); // id -> { proc }
let win;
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
    trafficLightPosition: { x: 14, y: 16 },
    show: !process.env.BF_SNAPSHOT, // Testläufe ohne Fokus-Klau
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload', 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));

  // Entwickler-Hilfe: BF_SNAPSHOT=/pfad.png speichert nach dem Start ein Bild und beendet.
  if (process.env.BF_SNAPSHOT) {
    win.showInactive();
    win.webContents.once('did-finish-load', () => setTimeout(async () => {
      const img = await win.webContents.capturePage();
      fs.writeFileSync(process.env.BF_SNAPSHOT, img.toPNG());
      app.quit();
    }, Number(process.env.BF_SNAPSHOT_DELAY || 3500)));
  }

  // Links aus dem Terminal im Standardbrowser öffnen, nie im App-Fenster.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
}

function send(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

ipcMain.handle('pty:create', (_e, { cols, rows, cwd }) => {
  const id = nextId++;
  const shellPath = process.env.SHELL || '/bin/zsh';
  const proc = pty.spawn(shellPath, ['-l'], {
    name: 'xterm-256color',
    cols: cols || 120,
    rows: rows || 32,
    cwd: cwd && fs.existsSync(cwd) ? cwd : os.homedir(),
    env: {
      ...process.env,
      TERM: 'xterm-256color',
      COLORTERM: 'truecolor',
      TERM_PROGRAM: 'Bertfinity',
      BERTFINITY: '1',
      BASH_SILENCE_DEPRECATION_WARNING: '1',
    },
  });
  proc.onData((data) => send('pty:data', { id, data }));
  proc.onExit(({ exitCode }) => {
    sessions.delete(id);
    send('pty:exit', { id, exitCode });
  });
  sessions.set(id, { proc });
  return id;
});

ipcMain.on('pty:write', (_e, { id, data }) => { if (process.env.BF_DEBUG) console.log('WRITE', JSON.stringify(data)); sessions.get(id)?.proc.write(data); });
ipcMain.on('pty:resize', (_e, { id, cols, rows }) => {
  try { sessions.get(id)?.proc.resize(cols, rows); } catch { /* Prozess schon beendet */ }
});
ipcMain.on('pty:kill', (_e, { id }) => sessions.get(id)?.proc.kill());

ipcMain.handle('fs:isDir', (_e, p) => {
  try { return fs.statSync(p).isDirectory(); } catch { return false; }
});

ipcMain.handle('fs:list', (_e, dir) => {
  try {
    return fs.readdirSync(dir, { withFileTypes: true })
      .filter((d) => !d.name.startsWith('.') && d.name !== 'node_modules')
      .map((d) => ({ name: d.name, path: path.join(dir, d.name), dir: d.isDirectory() }))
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
  const list = [...skillsIn(path.join(home, '.claude', 'skills'), 'Eigene')];
  try {
    const reg = JSON.parse(fs.readFileSync(path.join(home, '.claude', 'plugins', 'installed_plugins.json'), 'utf8'));
    for (const [key, installs] of Object.entries(reg.plugins || {})) {
      const plugin = key.split('@')[0];
      for (const inst of installs) list.push(...skillsIn(path.join(inst.installPath, 'skills'), plugin, plugin));
    }
  } catch { /* keine Plugins */ }
  if (projectDir) list.push(...skillsIn(path.join(projectDir, '.claude', 'skills'), 'Projekt'));
  return list;
});

app.whenReady().then(createWindow);
app.on('window-all-closed', () => {
  for (const { proc } of sessions.values()) proc.kill();
  app.quit();
});
