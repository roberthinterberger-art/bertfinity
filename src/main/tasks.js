// Bertfinity – tägliche Agenten-Aufgaben: Speichern, Zeitplan (launchd), Postfach.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execFile, execFileSync, spawn } = require('node:child_process');

const LABEL_PREFIX = 'com.bertfinity.task.';
const AGENTS_DIR = path.join(os.homedir(), 'Library', 'LaunchAgents');
const uid = process.getuid();

module.exports = setupTasks;
function setupTasks({ ipcMain, dataDir, pluginDir, runnerPath, send }) {
  const tasksFile = path.join(dataDir, 'tasks.json');
  const inbox = path.join(dataDir, 'inbox');
  const logDir = path.join(dataDir, 'logs');
  fs.mkdirSync(inbox, { recursive: true });
  fs.mkdirSync(logDir, { recursive: true });

  // Pfade von node und claude aus der Login-Shell holen – launchd kennt kein PATH.
  let shellEnv = { node: 'node', claude: 'claude', path: process.env.PATH };
  try {
    const out = execFileSync(process.env.SHELL || '/bin/bash',
      ['-lc', 'command -v node; command -v claude; echo "$PATH"'],
      { encoding: 'utf8', timeout: 10000, env: { ...process.env, BASH_SILENCE_DEPRECATION_WARNING: '1' } })
      .trim().split('\n').slice(-3);
    shellEnv = { node: out[0], claude: out[1], path: out[2] };
  } catch { /* Fallback auf Standardwerte */ }

  function load() {
    try { return JSON.parse(fs.readFileSync(tasksFile, 'utf8')); } catch { return { tasks: [] }; }
  }
  function save(cfg) {
    cfg.pluginDir = pluginDir;
    cfg.claudePath = shellEnv.claude;
    cfg.path = shellEnv.path;
    fs.writeFileSync(tasksFile, JSON.stringify(cfg, null, 2));
  }

  const plistPath = (id) => path.join(AGENTS_DIR, `${LABEL_PREFIX}${id}.plist`);
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  function buildPlist(task) {
    const [hour, minute] = task.time.split(':').map(Number);
    // launchd: Weekday 0 = Sonntag … 6 = Samstag. Keine Tage = täglich.
    const days = task.days?.length ? task.days : [null];
    const intervals = days.map((d) => `      <dict>
        ${d === null ? '' : `<key>Weekday</key><integer>${d}</integer>`}
        <key>Hour</key><integer>${hour}</integer>
        <key>Minute</key><integer>${minute}</integer>
      </dict>`).join('\n');
    return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${LABEL_PREFIX}${esc(task.id)}</string>
  <key>ProgramArguments</key>
  <array>
    <string>${esc(shellEnv.node)}</string>
    <string>${esc(runnerPath)}</string>
    <string>${esc(dataDir)}</string>
    <string>${esc(task.id)}</string>
  </array>
  <key>StartCalendarInterval</key>
  <array>
${intervals}
  </array>
  <key>StandardOutPath</key><string>${esc(path.join(logDir, task.id + '.log'))}</string>
  <key>StandardErrorPath</key><string>${esc(path.join(logDir, task.id + '.log'))}</string>
  <key>ProcessType</key><string>Background</string>
</dict>
</plist>
`;
  }
  function writePlist(task) {
    fs.mkdirSync(AGENTS_DIR, { recursive: true });
    fs.writeFileSync(plistPath(task.id), buildPlist(task));
  }

  const launchctl = (...args) => new Promise((res) => execFile('/bin/launchctl', args, (err) => res(!err)));

  async function unschedule(id) {
    await launchctl('bootout', `gui/${uid}/${LABEL_PREFIX}${id}`);
    try { fs.unlinkSync(plistPath(id)); } catch { /* war nicht geplant */ }
  }
  async function schedule(task) {
    await unschedule(task.id);
    if (!task.enabled) return true;
    writePlist(task);
    return launchctl('bootstrap', `gui/${uid}`, plistPath(task.id));
  }

  setupTasks.buildPlist = buildPlist; // für Tests

  ipcMain.handle('tasks:list', () => load().tasks);

  ipcMain.handle('tasks:save', async (_e, task) => {
    if (!/^\d{1,2}:\d{2}$/.test(task.time || '')) throw new Error('Uhrzeit fehlt');
    if (!task.prompt?.trim()) throw new Error('Aufgabe fehlt');
    const cfg = load();
    task.id ||= `${task.agent}-${Date.now().toString(36)}`;
    task.enabled ??= true;
    const i = cfg.tasks.findIndex((t) => t.id === task.id);
    if (i >= 0) cfg.tasks[i] = task; else cfg.tasks.push(task);
    save(cfg);
    const ok = await schedule(task);
    return { task, scheduled: ok };
  });

  ipcMain.handle('tasks:delete', async (_e, id) => {
    const cfg = load();
    cfg.tasks = cfg.tasks.filter((t) => t.id !== id);
    save(cfg);
    await unschedule(id);
    return true;
  });

  const runningNow = new Set();
  ipcMain.handle('tasks:runNow', (_e, id) => {
    if (runningNow.has(id)) return false;
    save(load()); // Pfade aktuell halten
    runningNow.add(id);
    send('tasks:running', [...runningNow]);
    const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^CLAUDE/.test(k)));
    const child = spawn(shellEnv.node, [runnerPath, dataDir, id], {
      env: { ...env, PATH: shellEnv.path, BF_FORCE: '1' },
      stdio: 'ignore',
    });
    child.on('close', () => { runningNow.delete(id); send('tasks:running', [...runningNow]); });
    return true;
  });

  // ---------- Postfach ----------
  function listInbox() {
    const items = [];
    for (const f of fs.readdirSync(inbox)) {
      if (!f.endsWith('.json')) continue;
      try {
        const meta = JSON.parse(fs.readFileSync(path.join(inbox, f), 'utf8'));
        meta.file = path.join(inbox, f.replace(/\.json$/, '.md'));
        items.push(meta);
      } catch { /* halb geschrieben, beim nächsten Mal */ }
    }
    return items.sort((a, b) => b.created.localeCompare(a.created));
  }
  ipcMain.handle('inbox:list', listInbox);
  ipcMain.handle('inbox:read', (_e, file) => {
    if (path.dirname(file) !== inbox) return '';
    const metaFile = file.replace(/\.md$/, '.json');
    try {
      const meta = JSON.parse(fs.readFileSync(metaFile, 'utf8'));
      if (!meta.read) { meta.read = true; fs.writeFileSync(metaFile, JSON.stringify(meta, null, 2)); }
    } catch { /* egal */ }
    return fs.readFileSync(file, 'utf8');
  });
  ipcMain.handle('inbox:delete', (_e, file) => {
    if (path.dirname(file) !== inbox) return false;
    for (const f of [file, file.replace(/\.md$/, '.json')]) try { fs.unlinkSync(f); } catch { /* weg */ }
    return true;
  });

  // Beim Start: Zeitpläne auf den aktuellen Ort der App umziehen (z. B. nach dem
  // Verschieben nach /Programme oder vom Entwicklungsordner in die fertige App).
  (async () => {
    const cfg = load();
    if (!cfg.tasks.length) return;
    save(cfg);
    for (const task of cfg.tasks.filter((x) => x.enabled)) {
      let current = '';
      try { current = fs.readFileSync(plistPath(task.id), 'utf8'); } catch { /* fehlt */ }
      if (current !== buildPlist(task)) await schedule(task);
    }
  })();

  let t;
  fs.watch(inbox, () => { clearTimeout(t); t = setTimeout(() => send('inbox:changed'), 300); });
};
