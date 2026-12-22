// „Blender verbinden …“ (Menü „Bertfinity“): offizieller MCP-Connector von Blender Lab.
// Bertfinity liefert ihn nicht mit (GPL), sondern lädt beim Einrichten genau die geprüfte Fassung
// von projects.blender.org (Prüfsumme fest eingetragen) und die Laufzeit-Pakete von PyPI
// (resources/blender/requirements.txt, feste Versionen mit Prüfsummen).
// - Server: <Datenordner>/blender/server, läuft mit dem Python, das in Blender steckt (kein eigenes Python nötig).
// - Erweiterung in Blender: `blender --command extension install-file` (Kennung „mcp“, Port 9876, nur dieser Mac).
//   „Allow Online Access“ schaltet der Nutzer selbst in Blender ein, das macht Bertfinity nie.
// - Für `claude` in den Tabs kommt der Server in die MCP-Datei von lightroom.js (extraServers).
//   Geplante Aufgaben: run-task.mjs baut die Einstellung selbst (findBlender/serverDef dort gleich halten).
// Achtung: Der Connector führt beliebiges Python in Blender aus. Eine Sperre wie bei Lightroom gibt es
// nicht; darum freiwillig und standardmäßig aus.
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const crypto = require('node:crypto');
const { execFile, execFileSync } = require('node:child_process');

const VERSION = '1.0.3';
const BASIS = `https://projects.blender.org/lab/blender_mcp/releases/download/v${VERSION}/`;
const PAKETE = {
  server: { name: `blender-${VERSION}.mcpb`, sha256: 'd6fe04dd17767f7c7fb452142f1f0e6787db575db49f3976a166142683b5b97e' },
  addon: { name: `mcp-${VERSION}.zip`, sha256: 'a7a9da816192502e5a0a202a396444e266b47d8fc4f74ad4698048bd43040707' },
};
const MAX_BYTES = 30 * 1024 * 1024;
const MIN_BLENDER = [5, 1];
const MCP_NAME = 'blender';
// Nur nachschlagen und ansehen: ohne Rückfrage.
const READ_TOOLS = ['search_api_docs', 'search_manual_docs', 'get_python_api_docs', 'get_objects_summary', 'get_object_detail_summary',
  'get_blendfile_summary_datablocks', 'get_blendfile_summary_missing_files', 'get_blendfile_summary_of_linked_libraries',
  'get_blendfile_summary_path_info', 'get_blendfile_summary_usage_guess'];

// Diese Werkzeuge öffnen .blend-Dateien ohne --disable-autoexec: Ein Skript in einer fremden Datei könnte starten.
// Darum gesperrt (auch in run-task.mjs, gleich halten). Der Skill blender rechnet stattdessen per Bash.
const CLI_TOOLS = ['execute_blender_code_for_cli', 'get_blendfile_summary_datablocks_for_cli', 'get_blendfile_summary_missing_files_for_cli',
  'get_blendfile_summary_of_linked_libraries_for_cli', 'get_blendfile_summary_path_info_for_cli', 'get_blendfile_summary_usage_guess_for_cli'];

// Blender im Ordner „Programme“ (auch dem des Benutzers) samt eingebautem Python.
function findBlender() {
  for (const app of ['/Applications/Blender.app', path.join(os.homedir(), 'Applications', 'Blender.app')]) {
    const bin = path.join(app, 'Contents', 'MacOS', 'Blender');
    const res = path.join(app, 'Contents', 'Resources');
    try {
      if (!fs.statSync(bin).isFile()) continue;
      for (const v of fs.readdirSync(res).filter((n) => /^\d+\.\d+$/.test(n))) {
        const dir = path.join(res, v, 'python', 'bin');
        let py;
        try { py = fs.readdirSync(dir).find((n) => /^python3\.\d+$/.test(n)); } catch { continue; }
        if (py) return { app, bin, version: v, python: path.join(dir, py), pyVersion: py.slice('python'.length) };
      }
      return { app, bin, version: '', python: null, pyVersion: '' };
    } catch { /* hier nicht */ }
  }
  return null;
}

module.exports = function blender({ dataDir, resDir, shell, onChange = () => {} }) {
  const dir = path.join(dataDir, 'blender');
  const serverDir = path.join(dir, 'server');
  const prefsFile = path.join(dataDir, 'blender.json');
  const requirements = path.join(resDir, 'blender', 'requirements.txt');

  let prefs = { an: false, version: '', py: '', blender: '' };
  try {
    const p = JSON.parse(fs.readFileSync(prefsFile, 'utf8'));
    prefs = { an: p.an === true, version: String(p.version || ''), py: String(p.py || ''), blender: String(p.blender || '') };
  } catch { /* noch nie eingerichtet */ }

  const save = () => {
    fs.mkdirSync(dataDir, { recursive: true });
    const tmp = `${prefsFile}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(prefs, null, 2), { mode: 0o600 });
    fs.renameSync(tmp, prefsFile);
  };
  const laeuft = () => {
    try { execFileSync('/usr/bin/pgrep', ['-x', 'Blender'], { timeout: 3000, stdio: 'ignore' }); return true; } catch { return false; }
  };
  const neuGenug = (b) => {
    const [a, c] = b.version.split('.').map(Number);
    return a > MIN_BLENDER[0] || (a === MIN_BLENDER[0] && c >= MIN_BLENDER[1]);
  };
  const serverDa = () => fs.existsSync(path.join(serverDir, 'blmcp', '__init__.py'));

  function status() {
    const b = findBlender();
    // Nach einem Blender-Update kann das eingebaute Python neuer sein: Dann passen die Pakete nicht mehr.
    const passt = !!b && serverDa() && prefs.py === b.pyVersion && prefs.version === VERSION
      && prefs.blender === b.version; // Erweiterungen gelten je Blender-Version
    return {
      an: prefs.an, installiert: !!b, version: b?.version || '', neuGenug: !!b && !!b.python && neuGenug(b),
      laeuft: laeuft(), connector: VERSION, passt, busy,
    };
  }

  const run = (cmd, args, { env = {}, timeout = 300_000 } = {}) => new Promise((resolve, reject) => {
    const e = { ...process.env, ...env };
    for (const k of Object.keys(e)) if (/^(PYTHON|PIP_)/.test(k) && !(k in env)) delete e[k];
    delete e.ELECTRON_RUN_AS_NODE;
    execFile(cmd, args, { env: e, timeout, cwd: os.tmpdir(), maxBuffer: 20 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) { err.ausgabe = `${stdout}\n${stderr}`.trim().slice(-1500); reject(err); } else resolve(stdout);
    });
  });

  async function laden(paket, ziel) {
    const r = await fetch(BASIS + paket.name, { signal: AbortSignal.timeout(180_000) });
    if (!r.ok) throw new Error(`Download von projects.blender.org ging nicht (${r.status}).`);
    if (Number(r.headers.get('content-length')) > MAX_BYTES) throw new Error('Der Download ist unerwartet groß.');
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length > MAX_BYTES || crypto.createHash('sha256').update(buf).digest('hex') !== paket.sha256) {
      throw new Error('Der Download stimmt nicht mit der geprüften Fassung überein. Es wurde nichts installiert.');
    }
    fs.writeFileSync(ziel, buf, { mode: 0o600 });
  }

  let busy = false;
  async function install() {
    if (busy) return { ok: false, grund: 'Die Einrichtung läuft schon.' };
    const b = findBlender();
    if (!b || !b.python) return { ok: false, grund: 'Bertfinity findet Blender nicht im Ordner „Programme“.' };
    if (!neuGenug(b)) return { ok: false, grund: `Der Connector braucht Blender ab Version ${MIN_BLENDER.join('.')}. Gefunden: ${b.version}.` };
    if (laeuft()) return { ok: false, grund: 'Blender läuft gerade. Bitte beende es zuerst, oder warte, falls Claude damit im Hintergrund rechnet.' };
    busy = true;
    const tmp = path.join(dataDir, `blender-neu-${process.pid}`);
    try {
      for (const n of fs.readdirSync(dataDir)) if (/^blender-neu-\d+$/.test(n)) fs.rmSync(path.join(dataDir, n), { recursive: true, force: true }); // Reste eines Abbruchs
      const neu = path.join(tmp, 'server');
      fs.mkdirSync(neu, { recursive: true, mode: 0o700 });
      const mcpb = path.join(tmp, PAKETE.server.name);
      const zip = path.join(tmp, PAKETE.addon.name);
      await laden(PAKETE.server, mcpb);
      await laden(PAKETE.addon, zip);
      await run('/usr/bin/unzip', ['-q', mcpb, 'blmcp/*', '-d', neu]);
      await run(b.python, ['-I', '-B', '-m', 'pip', 'install', '--no-input', '--disable-pip-version-check', '--no-cache-dir',
        '--index-url', 'https://pypi.org/simple', '--require-hashes', '--only-binary', ':all:', '--target', neu, '-r', requirements],
      { env: { PIP_CONFIG_FILE: '/dev/null' } });
      await run(b.python, ['-P', '-s', '-B', '-c', 'import blmcp'], { env: { PYTHONPATH: neu }, timeout: 60_000 });
      await run(b.bin, ['--command', 'extension', 'install-file', '-r', 'user_default', '--enable', zip], { timeout: 120_000 });
      if (fs.existsSync(dir)) await shell.trashItem(dir);
      fs.renameSync(tmp, dir);
      prefs = { an: true, version: VERSION, py: b.pyVersion, blender: b.version };
      save();
      onChange();
      return { ok: true };
    } catch (err) {
      console.error('Bertfinity: Blender-Connector:', err.message, err.ausgabe || '');
      try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* egal */ }
      return { ok: false, grund: err.ausgabe !== undefined ? 'Die Einrichtung hat nicht geklappt. Prüf die Internetverbindung und versuch es noch einmal.'
        : err.name === 'TimeoutError' || err.message === 'fetch failed' ? 'Der Download ging nicht. Prüf die Internetverbindung.' : err.message };
    } finally { busy = false; }
  }

  // Ausschalten: Claude bekommt den Connector nicht mehr, Server in den Papierkorb, Erweiterung aus Blender
  // entfernen (nur wenn Blender zu ist und sie von uns stammt, also hier eingerichtet wurde).
  async function ausschalten() {
    if (busy) return { ok: false, grund: 'Die Einrichtung läuft noch.' };
    busy = true;
    try {
      prefs = { an: false, version: '', py: '', blender: '' };
      save(); // zuerst: Claude verliert den Zugang sofort (ab dem nächsten Start im Tab)
      onChange();
      let erweiterungBleibt = true;
      const b = findBlender();
      if (b && !laeuft()) { try { await run(b.bin, ['--command', 'extension', 'remove', 'user_default.mcp'], { timeout: 60_000 }); erweiterungBleibt = false; } catch { /* bleibt */ } }
      if (fs.existsSync(dir)) await shell.trashItem(dir);
      return { ok: true, erweiterungBleibt };
    } catch (err) {
      return { ok: false, grund: `Das ging nicht ganz: ${err.message}` };
    } finally { busy = false; }
  }

  // Für claude in den Tabs. Fehlt etwas (Blender weg, anderes Python), gibt es keinen Eintrag: claude startet immer.
  function servers() {
    if (!prefs.an) return {};
    const b = findBlender();
    if (!b?.python || !serverDa() || prefs.py !== b.pyVersion) return {};
    return { [MCP_NAME]: {
      type: 'stdio',
      command: b.python,
      args: ['-P', '-s', '-B', '-m', 'blmcp'], // -P: nie Module aus dem Projektordner laden
      env: { PYTHONPATH: serverDir, BLENDER_PATH: b.bin },
    } };
  }
  // Eigene Dateien der Anbindung ändert nur Bertfinity (Bremse, keine Sperre).
  const rel = (p) => (p.startsWith(os.homedir() + path.sep) ? `~/${path.relative(os.homedir(), p)}` : `/${p}`);
  const permissions = () => (Object.keys(servers()).length ? {
    allow: READ_TOOLS.map((t) => `mcp__${MCP_NAME}__${t}`),
    deny: [...CLI_TOOLS.map((t) => `mcp__${MCP_NAME}__${t}`), `Edit(${rel(prefsFile)})`, `Edit(${rel(dir)}/**)`, `Edit(${rel(path.join(dataDir, 'lightroom-mcp.json'))})`],
  } : null);

  return { status, install, ausschalten, servers, permissions, statusFile: () => prefsFile,
    openBlender: () => { const b = findBlender(); if (b) shell.openPath(b.app); } };
};
