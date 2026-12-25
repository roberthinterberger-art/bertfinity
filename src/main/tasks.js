// Bertfinity – geplante Agenten-Aufgaben (regelmäßig oder einmalig): Speichern, Zeitplan (launchd), Postfach.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execFile, spawn } = require('node:child_process');

const AGENTS_DIR = path.join(os.homedir(), 'Library', 'LaunchAgents');
const uid = process.getuid();
// Aufgaben-IDs: <agent>-<zeitstempel>; Agenten-Kurznamen dürfen Bindestriche enthalten.
const TASK_ID_RE = /^[a-z][a-z0-9-]*-[a-z0-9]+$/;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Wissens-Check: fest eingebaute Aufgabe (Einstellung im Agentur-Wissen, nicht im Aufgaben-Formular).
// Der Läufer gibt ihr einen festen Auftrag, liest nur und arbeitet im Agentur-Ordner.
const GARTEN_ID = 'claude-garten';

module.exports = setupTasks;
function setupTasks({ ipcMain, dataDir, pluginDir, team, agenturDir, wissen, runnerPath, send, labelPrefix = 'com.bertfinity.task.' }) {
  const tasksFile = path.join(dataDir, 'tasks.json');
  const inbox = path.join(dataDir, 'inbox');
  const logDir = path.join(dataDir, 'logs');
  fs.mkdirSync(inbox, { recursive: true });
  fs.mkdirSync(logDir, { recursive: true });

  // Fehlt die Datei, gibt es noch keine Aufgaben. Ist sie unlesbar, Fehler werfen –
  // sonst würde das nächste Speichern alle Aufgaben mit einer leeren Liste überschreiben.
  function load() {
    let text;
    try { text = fs.readFileSync(tasksFile, 'utf8'); } catch (e) {
      if (e.code === 'ENOENT') return { tasks: [] };
      throw new Error(`Die Aufgabenliste (tasks.json) ließ sich nicht lesen: ${e.message}`);
    }
    let cfg;
    try { cfg = JSON.parse(text); } catch {
      throw new Error(`Die Aufgabenliste ist beschädigt und wurde nicht verändert: ${tasksFile}`);
    }
    cfg.tasks = (Array.isArray(cfg.tasks) ? cfg.tasks : []).filter(validTask);
    return cfg;
  }
  function save(cfg) {
    cfg.pluginDir = pluginDir;
    cfg.teamPluginDir = team.teamDir;
    cfg.agenturDir = agenturDir;
    // Für den Läufer: welche Agenten es gibt (Leitung verteilt nur an sichtbare).
    cfg.agents = team.active().map(({ id, type, label, description }) => ({ id, type, label, description }));
    if (shellEnv.ok) Object.assign(cfg, { claudePath: shellEnv.claude, path: shellEnv.path });
    // Atomar: erst eine temporäre Datei, dann umbenennen. So liest der Läufer nie eine halbe Datei.
    const tmp = `${tasksFile}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(cfg, null, 2));
    fs.renameSync(tmp, tasksFile);
  }

  // Läufer startet mit dem Node, das in der App steckt; nur claude muss installiert sein.
  const nodePath = process.execPath;
  // Direkt vom DMG oder aus „Downloads“ (App Translocation) ist der Pfad nicht von Dauer.
  const tempLocation = /\/AppTranslocation\/|^\/Volumes\//.test(nodePath);
  const isExe = (p) => {
    try { fs.accessSync(p, fs.constants.X_OK); return path.isAbsolute(p) && fs.statSync(p).isFile(); } catch { return false; }
  };

  // Pfad von claude aus der Login-Shell holen – launchd kennt kein PATH.
  // Nur gültige Werte übernehmen; sonst übliche Orte, sonst zuletzt gespeichert.
  let saved = { tasks: [] };
  try { saved = load(); } catch (e) { console.error(e.message); }
  let shellEnv = { ok: false, claude: saved.claudePath, path: saved.path || process.env.PATH };
  const shellReady = new Promise((resolve) => {
    // whence (zsh) bzw. type -P (bash) finden die Datei auch hinter Alias oder Funktion.
    const script = 'echo "@@CLAUDE=$( (whence -p claude || type -P claude) 2>/dev/null )"; echo "@@PATH=$PATH"';
    execFile(process.env.SHELL || '/bin/zsh', ['-ilc', script],
      { encoding: 'utf8', timeout: 15000, env: { ...process.env, BASH_SILENCE_DEPRECATION_WARNING: '1' } },
      (_err, stdout = '') => {
        const get = (k) => stdout.match(new RegExp(`^@@${k}=(.*)$`, 'm'))?.[1]?.trim();
        const home = os.homedir();
        const claude = [get('CLAUDE'), saved.claudePath, path.join(home, '.local/bin/claude'), path.join(home, '.claude/local/claude'),
          '/opt/homebrew/bin/claude', '/usr/local/bin/claude'].find((p) => p && isExe(p));
        if (claude) shellEnv = { ok: true, claude, path: get('PATH') || shellEnv.path };
        resolve();
      });
  });

  // ---------- Prüfen, was aus der Oberfläche kommt ----------
  function validTask(t) {
    return t && typeof t.id === 'string' && TASK_ID_RE.test(t.id)
      && typeof t.agent === 'string' && TASK_ID_RE.test(`${t.agent}-x`)
      && /^([01]?\d|2[0-3]):[0-5]\d$/.test(t.time || '')
      && Array.isArray(t.days) && t.days.every((d) => Number.isInteger(d) && d >= 0 && d <= 6)
      && (t.once === undefined || validDate(t.once));
  }
  // Einmalig: Datum als JJJJ-MM-TT, muss ein echtes Kalenderdatum sein.
  function validDate(s) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(s))) return false;
    const [y, m, d] = s.split('-').map(Number);
    const dt = new Date(y, m - 1, d);
    return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
  }
  const onceAt = (task) => { const [y, m, d] = task.once.split('-').map(Number); const [h, mi] = task.time.split(':').map(Number); return new Date(y, m - 1, d, h, mi); };

  const plistPath = (id) => path.join(AGENTS_DIR, `${labelPrefix}${id}.plist`);
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  function buildPlist(task) {
    const [hour, minute] = task.time.split(':').map(Number);
    // launchd: Weekday 0 = Sonntag … 6 = Samstag. Keine Tage = täglich.
    // Einmalig: Monat + Tag (launchd kennt kein Jahr; der Läufer prüft das Jahr und schaltet die Aufgabe danach ab).
    const once = task.once ? task.once.split('-').map(Number) : null;
    const days = once ? [null] : task.days.length ? task.days : [null];
    const intervals = days.map((d) => `      <dict>
        ${once ? `<key>Month</key><integer>${once[1]}</integer>
        <key>Day</key><integer>${once[2]}</integer>` : d === null ? '' : `<key>Weekday</key><integer>${Number(d)}</integer>`}
        <key>Hour</key><integer>${hour}</integer>
        <key>Minute</key><integer>${minute}</integer>
      </dict>`).join('\n');
    return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${labelPrefix}${esc(task.id)}</string>
  <key>ProgramArguments</key>
  <array>
    <string>${esc(nodePath)}</string>
    <string>${esc(runnerPath)}</string>
    <string>${esc(dataDir)}</string>
    <string>${esc(task.id)}</string>
  </array>
  <key>EnvironmentVariables</key>
  <dict><key>ELECTRON_RUN_AS_NODE</key><string>1</string></dict>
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
  setupTasks.buildPlist = buildPlist; // für Tests

  const launchctl = (...args) => new Promise((res) => execFile('/bin/launchctl', args, (err) => res(!err)));

  async function unschedule(id) {
    await launchctl('bootout', `gui/${uid}/${labelPrefix}${id}`);
    try { fs.unlinkSync(plistPath(id)); } catch { /* war nicht geplant */ }
  }
  async function schedule(task) {
    await unschedule(task.id);
    if (!task.enabled) return true;
    fs.mkdirSync(AGENTS_DIR, { recursive: true });
    fs.writeFileSync(plistPath(task.id), buildPlist(task));
    // launchd entfernt den alten Eintrag asynchron – kurz nachfassen.
    for (let i = 0; i < 6; i++) {
      if (await launchctl('bootstrap', `gui/${uid}`, plistPath(task.id))) return true;
      await sleep(300);
    }
    return false;
  }

  ipcMain.handle('tasks:list', () => load().tasks);

  ipcMain.handle('tasks:save', async (_e, input) => {
    await shellReady;
    if (!shellEnv.ok) throw new Error('Claude Code wurde nicht gefunden. Bitte installieren und Bertfinity neu starten.');
    if (tempLocation) throw new Error('Bitte Bertfinity zuerst in den Ordner „Programme“ ziehen und von dort starten.');
    const cwd = String(input.cwd || '');
    if (!path.isAbsolute(cwd) || !fs.existsSync(cwd) || !fs.statSync(cwd).isDirectory()) throw new Error('Bitte einen existierenden Projektordner angeben.');
    if (input.id === GARTEN_ID) throw new Error('Den Wissens-Check stellst du im Agentur-Wissen ein.');
    if (!String(input.prompt || '').trim()) throw new Error('Bitte beschreiben, was der Agent tun soll.');
    if (input.agent !== 'claude' && !team.active().some((a) => a.id === input.agent)) throw new Error('Diesen Agenten gibt es nicht (mehr) oder er ist ausgeblendet.');
    const task = {
      id: input.id || `${input.agent}-${Date.now().toString(36)}`,
      agent: input.agent,
      agentLabel: String(input.agentLabel || input.agent).slice(0, 40),
      prompt: String(input.prompt).trim().slice(0, 4000),
      time: String(input.time || ''),
      days: input.once ? [] : [...new Set((input.days || []).map(Number))],
      ...(input.once ? { once: String(input.once) } : {}),
      cwd,
      enabled: input.enabled !== false,
      allowWrite: input.allowWrite === true,
      ...(input.allowWrite === true && input.sandbox === true ? { sandbox: true } : {}),
      ...(input.agent === 'claude' && input.auftrag === true ? { auftrag: true } : {}),
      // Nur bekannte Kurznamen oder echte Modell-Kennungen, nichts, das wie eine Option aussieht.
      ...(/^(sonnet|opus|haiku|claude-[a-z0-9.-]{1,60})$/.test(String(input.model || '')) ? { model: String(input.model) } : {}),
    };
    if (!validTask(task)) throw new Error('Ungültige Angaben (Uhrzeit, Tage oder Datum prüfen).');
    if (task.once && task.enabled && onceAt(task) <= new Date()) throw new Error('Datum und Uhrzeit liegen in der Vergangenheit.');
    const cfg = load();
    const i = cfg.tasks.findIndex((t) => t.id === task.id);
    if (i >= 0) cfg.tasks[i] = task; else cfg.tasks.push(task);
    save(cfg);
    const ok = await schedule(task);
    return { task, scheduled: ok };
  });

  // Läuft die Aufgabe gerade? „Jetzt ausführen“ kennt die App selbst; einen Lauf über
  // launchd verrät `launchctl list <label>` mit einer PID.
  function launchdPid(id) {
    return new Promise((res) => execFile('/bin/launchctl', ['list', `${labelPrefix}${id}`], { encoding: 'utf8' },
      (err, out = '') => res(err ? null : Number(out.match(/"PID"\s*=\s*(\d+)/)?.[1]) || null)));
  }
  ipcMain.handle('tasks:isRunning', async (_e, id) => {
    if (!TASK_ID_RE.test(String(id))) return false;
    return runningNow.has(id) || !!(await launchdPid(id));
  });
  // Alle laufenden Aufgaben, auch die von launchd gestarteten (für den Stopp-Knopf).
  ipcMain.handle('tasks:runningAll', async () => {
    let list = [];
    try { list = load().tasks; } catch { return [...runningNow]; }
    const pids = await Promise.all(list.filter((t) => t.enabled && !runningNow.has(t.id)).map(async (t) => ((await launchdPid(t.id)) ? t.id : null)));
    return [...runningNow, ...pids.filter(Boolean)];
  });

  // Stoppen bricht nur den laufenden Durchgang ab; Aufgabe und Zeitplan bleiben.
  // Der Läufer fängt SIGTERM ab, beendet claude und schreibt „abgebrochen“ ins Postfach.
  ipcMain.handle('tasks:stop', async (_e, id) => {
    if (!TASK_ID_RE.test(String(id))) return false;
    const child = runChildren.get(id);
    if (child) { child.kill('SIGTERM'); return true; }
    if (!(await launchdPid(id))) return false;
    return launchctl('kill', 'SIGTERM', `gui/${uid}/${labelPrefix}${id}`);
  });

  // Löschen bricht einen laufenden Durchgang ab: den von „Jetzt ausführen“ direkt,
  // den über launchd per bootout (in unschedule). Der Läufer schreibt dann „abgebrochen“ ins Postfach.
  ipcMain.handle('tasks:delete', async (_e, id) => {
    if (!TASK_ID_RE.test(String(id))) return false;
    const cfg = load();
    cfg.tasks = cfg.tasks.filter((t) => t.id !== id);
    save(cfg);
    runChildren.get(id)?.kill('SIGTERM');
    await unschedule(id);
    return true;
  });

  const runChildren = new Map();
  const runningNow = new Set();
  const doneRunning = (id) => { runningNow.delete(id); runChildren.delete(id); send('tasks:running', [...runningNow]); };
  ipcMain.handle('tasks:runNow', (_e, id) => runNow(id));
  async function runNow(id) {
    if (runningNow.has(id) || !load().tasks.some((t) => t.id === id)) return false;
    await shellReady;
    save(load()); // Pfade aktuell halten
    runningNow.add(id);
    send('tasks:running', [...runningNow]);
    const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(CLAUDE|BERTFINITY|BF_)/.test(k)));
    const child = spawn(nodePath, [runnerPath, dataDir, id], {
      env: { ...env, PATH: shellEnv.path, BF_FORCE: '1', ELECTRON_RUN_AS_NODE: '1' },
      stdio: 'ignore',
    });
    runChildren.set(id, child);
    child.on('error', () => doneRunning(id));
    child.on('close', () => doneRunning(id));
    return true;
  }

  // ---------- Wissens-Check ----------
  const gartenOf = (cfg) => cfg.tasks.find((t) => t.id === GARTEN_ID && t.garten === true) || null;
  async function gartenReady() {
    await shellReady;
    if (!shellEnv.ok) throw new Error('Claude Code wurde nicht gefunden. Bitte installieren und Bertfinity neu starten.');
    if (tempLocation) throw new Error('Bitte Bertfinity zuerst in den Ordner „Programme“ ziehen und von dort starten.');
    if (!agenturDir || !fs.existsSync(agenturDir)) throw new Error('Den Ordner für das Agentur-Wissen gibt es nicht.');
  }
  function gartenTask(prev, { enabled, day, time }) {
    return {
      id: GARTEN_ID, agent: 'claude', agentLabel: 'Wissens-Check', garten: true,
      prompt: 'Wissens-Check: Agentur-Wissen auf Widersprüche, Doppeltes und Veraltetes prüfen',
      time: /^([01]?\d|2[0-3]):[0-5]\d$/.test(String(time || '')) ? String(time) : prev?.time || '08:00',
      days: [Number.isInteger(day) && day >= 0 && day <= 6 ? day : prev?.days?.[0] ?? 1],
      cwd: agenturDir, enabled: enabled === true, allowWrite: false,
    };
  }
  ipcMain.handle('garten:get', () => {
    let t = null;
    try { t = gartenOf(load()); } catch { /* Liste unlesbar: wie „aus“ */ }
    const last = listInbox().find((m) => m.taskId === GARTEN_ID);
    return { enabled: !!t?.enabled, day: t?.days?.[0] ?? 1, time: t?.time || '08:00', running: runningNow.has(GARTEN_ID), last: last ? { created: last.created, title: last.title, file: last.file, read: !!last.read } : null };
  });
  ipcMain.handle('garten:set', async (_e, arg = {}) => {
    await gartenReady();
    const cfg = load();
    const task = gartenTask(gartenOf(cfg), arg);
    cfg.tasks = cfg.tasks.filter((t) => t.id !== GARTEN_ID).concat(task);
    save(cfg);
    return { scheduled: await schedule(task) };
  });
  // Jetzt prüfen: legt die Aufgabe bei Bedarf (ausgeschaltet) an und startet sie einmal.
  ipcMain.handle('garten:runNow', async () => {
    await gartenReady();
    const cfg = load();
    if (!gartenOf(cfg)) {
      cfg.tasks = cfg.tasks.filter((t) => t.id !== GARTEN_ID).concat(gartenTask(null, { enabled: false }));
      save(cfg);
    }
    return runNow(GARTEN_ID);
  });

  // Agenten geändert: Aufgaben selbst gelöschter Agenten entfernen. Fehlt ein Agent nur (geteilter
  // Ordner lädt noch, Teilen ein-/ausgeschaltet, Kollege hat ihn entfernt) oder ist er ausgeblendet:
  // Aufgabe nur pausieren, sie taucht mit dem Agenten wieder auf.
  team.onChange(async () => {
    await shellReady;
    const cfg = load();
    const all = new Set(['claude', ...team.all().map((a) => a.id)]);
    const visible = new Set(['claude', ...team.active().map((a) => a.id)]);
    const deleted = team.takeDeleted();
    const drop = [];
    const pause = [];
    cfg.tasks = cfg.tasks.filter((t) => {
      if (!all.has(t.agent) && deleted.has(t.agent)) { drop.push(t); return false; }
      if (!visible.has(t.agent) && t.enabled) { t.enabled = false; pause.push(t); }
      return true;
    });
    save(cfg); // auch ohne Treffer: Agentenliste für den Läufer aktualisieren
    for (const t of [...drop, ...pause]) await unschedule(t.id);
    if (drop.length || pause.length) send('tasks:changed');
  });

  // ---------- Postfach ----------
  function listInbox() {
    const items = [];
    for (const f of fs.readdirSync(inbox)) {
      if (!f.endsWith('.json')) continue;
      try {
        const meta = JSON.parse(fs.readFileSync(path.join(inbox, f), 'utf8'));
        meta.file = path.join(inbox, f.replace(/\.json$/, '.md'));
        meta.created = String(meta.created || '');
        meta.title = String(meta.title || 'Bericht');
        items.push(meta);
      } catch { /* halb geschrieben, beim nächsten Mal */ }
    }
    return items.sort((a, b) => b.created.localeCompare(a.created));
  }
  const inInbox = (file) => typeof file === 'string' && path.dirname(path.resolve(file)) === inbox && file.endsWith('.md');
  ipcMain.handle('inbox:list', listInbox);
  ipcMain.handle('inbox:read', (_e, file) => {
    if (!inInbox(file)) return '';
    const metaFile = file.replace(/\.md$/, '.json');
    try {
      const meta = JSON.parse(fs.readFileSync(metaFile, 'utf8'));
      if (!meta.read) { meta.read = true; fs.writeFileSync(metaFile, JSON.stringify(meta, null, 2)); }
    } catch { /* egal */ }
    try { return fs.readFileSync(file, 'utf8'); } catch { return ''; }
  });
  // Eine Lehre eintragen: ins Handbuch oder in die Notizen eines Agenten. Genutzt vom Postfach und von den
  // Vorschlägen der Kollegen (schnittstelle.js).
  function lehreAblegen(lesson) {
    const d = new Date();
    const line = `- ${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}: ${String(lesson.text).replace(/\s+/g, ' ').trim()}`;
    if (lesson.target === 'notiz') {
      const agent = team.all().find((a) => a.id === lesson.agent);
      if (!agent) throw new Error('Diesen Agenten gibt es nicht (mehr).');
      wissen?.mustWrite('notizen');
      const notes = path.join(wissen ? wissen.paths().notizen : path.join(agenturDir, 'notizen'), `${agent.id}.md`);
      fs.mkdirSync(path.dirname(notes), { recursive: true });
      let text = '';
      try { text = fs.readFileSync(notes, 'utf8'); } catch { /* neu */ }
      // Nach Themen geordnet: nicht ans letzte Thema hängen, sondern unter „Neu“ sammeln.
      const neu = text.match(/^##[ \t]+Neu[ \t]*\r?$/m);
      if (neu) {
        const ab = neu.index + neu[0].length;
        const next = text.slice(ab).search(/^##\s/m);
        const ende = next < 0 ? text.length : ab + next;
        text = `${text.slice(0, ende).replace(/\s*$/, '\n')}${line}\n${next < 0 ? '' : `\n${text.slice(ende)}`}`;
      } else {
        const kopf = /^##\s/m.test(text) ? '\n## Neu\n' : '';
        text = `${text ? text.replace(/\s*$/, '\n') : `# Notizen: ${agent.label}\n\n`}${kopf}${line}\n`;
      }
      writeAtomic(notes, text);
    } else {
      wissen?.mustWrite('handbuch');
      const hb = wissen ? wissen.paths().handbuch : path.join(agenturDir, 'handbuch.md');
      const text = fs.readFileSync(hb, 'utf8').replace(/\s*$/, '\n');
      const head = text.match(/^## Gelernt aus Aufträgen[^\n]*\n/m);
      let out;
      if (!head) out = `${text}\n## Gelernt aus Aufträgen\n${line}\n`;
      else {
        // Ans Ende dieses Abschnitts, also vor die nächste Überschrift „## “.
        const start = head.index + head[0].length;
        const next = text.slice(start).search(/^## /m);
        const end = next < 0 ? text.length : start + next;
        const before = text.slice(0, end).replace(/\s*$/, '\n');
        out = `${before}${line}\n${next < 0 ? '' : `\n${text.slice(end)}`}`;
      }
      writeAtomic(hb, out);
    }
  }
  // Lehre aus einem Auftrags-Bericht übernehmen (ins Handbuch oder in die Notizen eines Agenten)
  // oder verwerfen. Der Text kommt aus der Bericht-Datei, nicht aus der Oberfläche.
  ipcMain.handle('inbox:lesson', (_e, { file, index, apply }) => {
    if (!inInbox(file) || !Number.isInteger(index)) return false;
    const metaFile = file.replace(/\.md$/, '.json');
    const meta = JSON.parse(fs.readFileSync(metaFile, 'utf8'));
    const lesson = meta.lessons?.[index];
    if (!lesson || lesson.state) return false;
    if (apply) lehreAblegen(lesson);
    lesson.state = apply ? 'applied' : 'dismissed';
    writeAtomic(metaFile, JSON.stringify(meta, null, 2));
    return true;
  });
  function writeAtomic(file, body) {
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, body);
    fs.renameSync(tmp, file);
  }

  ipcMain.handle('inbox:delete', (_e, file) => {
    if (!inInbox(file)) return false;
    for (const f of [file, file.replace(/\.md$/, '.json')]) try { fs.unlinkSync(f); } catch { /* weg */ }
    return true;
  });

  // Beim Start: Zeitpläne auf den aktuellen Ort der App umziehen (z. B. nach dem
  // Verschieben nach /Programme) und Reste pausierter oder gelöschter Aufgaben entfernen.
  (async () => {
    await shellReady;
    let cfg;
    try { cfg = load(); } catch (e) { console.error(e.message); return; } // kaputte Datei: nichts anfassen
    // Einmalige Aufgaben, deren Termin mehr als 3 Tage vorbei ist, ohne dass sie liefen
    // (Mac war aus): als verpasst markieren. Der Läufer würde sie ohnehin nicht mehr starten.
    const missed = cfg.tasks.filter((t) => t.enabled && t.once && Date.now() - onceAt(t).getTime() > 3 * 86_400_000);
    for (const t of missed) { t.enabled = false; t.missed = true; }
    if (shellEnv.ok || missed.length) save(cfg);
    for (const t of missed) await unschedule(t.id);
    if (missed.length) send('tasks:changed');
    const known = new Set(cfg.tasks.filter((t) => t.enabled).map((t) => t.id));
    for (const task of cfg.tasks.filter((x) => x.enabled)) {
      let current = '';
      try { current = fs.readFileSync(plistPath(task.id), 'utf8'); } catch { /* fehlt */ }
      if (shellEnv.ok && !tempLocation && current !== buildPlist(task)) await schedule(task);
    }
    // Verwaiste plists nur aus dieser Variante (Label-Präfix) und nur mit unserem Datenordner.
    let files = [];
    try { files = fs.readdirSync(AGENTS_DIR); } catch { /* keiner */ }
    for (const f of files) {
      if (!f.startsWith(labelPrefix) || !f.endsWith('.plist')) continue;
      const id = f.slice(labelPrefix.length, -'.plist'.length);
      if (known.has(id)) continue;
      try { if (!fs.readFileSync(path.join(AGENTS_DIR, f), 'utf8').includes(`<string>${esc(dataDir)}</string>`)) continue; } catch { continue; }
      await unschedule(id);
    }
  })();

  let t;
  const ready = shellReady.then(() => ({ claude: shellEnv.ok, tempLocation }));
  fs.watch(inbox, () => { clearTimeout(t); t = setTimeout(() => send('inbox:changed'), 300); });
  return { ready, lehreAblegen };
}
