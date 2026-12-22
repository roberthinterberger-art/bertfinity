// Bertfinity – „Lightroom Classic verbinden …“ (Menü „Bertfinity“).
// Liefert die geprüfte Fassung von lightroom-mcp mit (resources/lightroom, Bau: tools/lightroom/build.sh):
// - Plugin „Bertfinity Fotobrücke“ kommt nur per Klick in der Einrichtung nach
//   ~/Library/Application Support/Adobe/Lightroom/Modules (keine Selbst-Installation).
// - Stufe „Lesen“ (Standard) oder „Ändern“: Bertfinity schreibt stufe.txt in den Plugin-Ordner,
//   das Plugin prüft sie bei jeder Änderung (BertfinityGuard.lua) und fragt zusätzlich in Lightroom nach.
//   Bertfinity merkt sich die Wahl im Speicher und stellt Plugin und stufe.txt wieder her,
//   wenn sie jemand ändert (Prüfung bei Änderungen im Ordner, spätestens nach 2 s, und jede Minute).
//   Der Ordnername gehört Bertfinity: Jede Abweichung geht in den Papierkorb (höchstens einmal je Minute).
// - Laufen zwei Fassungen (Dev und installiert), verwaltet nur eine das Plugin: Sperrdatei
//   verwalter.lock (PID) im config-Ordner. Die andere zeigt das in der Einrichtung und lässt das Plugin in Ruhe.
// - Vor „Ändern“ sichert Bertfinity den Katalog (.lrcat kopieren, nur bei geschlossenem Lightroom).
//   Den Katalog selbst fasst Bertfinity nie an.
// - MCP-Server für `claude` in den Tabs: <Datenordner>/lightroom-mcp.json (per --mcp-config, BERTFINITY_MCP);
//   geplante Aufgaben bekommen höchstens Lesen: lightroom-mcp-lesen.json.
// - Der Server läuft mit dem Node der App (ELECTRON_RUN_AS_NODE), ohne Netz.
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');

const LR_APP = '/Applications/Adobe Lightroom Classic/Adobe Lightroom Classic.app';
const LR_PREFS_DOMAIN = 'com.adobe.LightroomClassicCC7';
const PLUGIN_NAME = 'BertfinityFotobruecke.lrplugin';
const MCP_NAME = 'fotobruecke';
// Lese-Werkzeuge: dürfen ohne Rückfrage laufen (gleiche Liste wie READ_ACTIONS in BertfinityGuard.lua).
const READ_TOOLS = ['search_photos', 'get_selected_photos', 'get_photo_metadata', 'get_photo_preview', 'get_photo_previews',
  'find_duplicate_groups', 'get_photo_stats', 'get_ai_metadata', 'list_folders', 'get_folder_photos', 'list_collections',
  'get_collection_photos', 'list_keywords', 'list_export_presets', 'summarize_develop_settings', 'list_develop_presets',
  'get_develop_preset', 'compare_develop_presets', 'get_lens_blur', 'list_develop_snapshots', 'list_spots', 'list_masks', 'get_mask'];

module.exports = function lightroom({ dataDir, resDir, keineMcp, shell, extraServers = () => ({}), onChange = () => {}, onRepaired = () => {} }) {
  const home = os.homedir();
  // BF_LR_MODULES / BF_LR_CONFIG nur für Tests (nie Roberts echte Ordner im Test anfassen).
  const modulesDir = process.env.BF_LR_MODULES || path.join(home, 'Library', 'Application Support', 'Adobe', 'Lightroom', 'Modules');
  const configDir = process.env.BF_LR_CONFIG || path.join(home, '.config', 'bertfinity-fotobruecke');
  const target = path.join(modulesDir, PLUGIN_NAME);
  const bundle = path.join(resDir, 'lightroom', PLUGIN_NAME);
  const serverJs = path.join(resDir, 'lightroom', 'server', 'dist', 'index.js');
  const prefsFile = path.join(dataDir, 'lightroom.json');
  const mcpFile = path.join(dataDir, 'lightroom-mcp.json');
  const mcpLesenFile = path.join(dataDir, 'lightroom-mcp-lesen.json');
  const exportDir = path.join(home, 'Pictures', 'Bertfinity Export');
  const lockFile = path.join(configDir, 'verwalter.lock');

  // Eine Sicherung zählt nur, wenn sie so liegt, wie sichern() sie anlegt:
  // <Katalogordner>/Bertfinity-Sicherung-JJJJ-MM-TT/<Name> HH-MM-SS.lrcat (dieselbe Regel prüft BertfinityGuard.lua).
  const sicherungGueltig = (katalog, datei) => typeof katalog === 'string' && typeof datei === 'string'
    && path.isAbsolute(katalog) && path.isAbsolute(datei) && !/[|\r\n]/.test(katalog + datei)
    && /\.lrcat$/i.test(datei) && path.normalize(datei) === datei
    && path.dirname(path.dirname(datei)) === path.dirname(katalog)
    && /^Bertfinity-Sicherung-\d{4}-\d{2}-\d{2}$/.test(path.basename(path.dirname(datei)))
    && (() => { try { return fs.statSync(datei).isFile(); } catch { return false; } })();

  // Wahl des Nutzers: einmal beim Start gelesen, danach gilt der Stand im Speicher.
  let prefs = { an: false, aendern: false, loeschen: false, freigabe: null, katalog: null, sicherungen: {} };
  try {
    const p = JSON.parse(fs.readFileSync(prefsFile, 'utf8'));
    prefs = {
      an: p.an === true,
      aendern: p.aendern === true && typeof p.freigabe === 'string' && /^[a-f0-9]{32}$/.test(p.freigabe),
      loeschen: p.loeschen === true,
      freigabe: typeof p.freigabe === 'string' && /^[a-f0-9]{32}$/.test(p.freigabe) ? p.freigabe : null,
      katalog: typeof p.katalog === 'string' && path.isAbsolute(p.katalog) ? p.katalog : null,
      sicherungen: Object.fromEntries(Object.entries(p.sicherungen && typeof p.sicherungen === 'object' ? p.sicherungen : {})
        .filter(([k, v]) => sicherungGueltig(k, v))),
    };
  } catch { /* noch nie eingerichtet */ }
  if (!prefs.an) prefs.aendern = false;
  if (!prefs.aendern) prefs.loeschen = false;

  const save = () => {
    const tmp = `${prefsFile}.${process.pid}.tmp`;
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(tmp, JSON.stringify(prefs, null, 2), { mode: 0o600 });
    fs.renameSync(tmp, prefsFile);
  };
  const writeAtomic = (file, text, mode = 0o600) => {
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, text, { mode });
    fs.renameSync(tmp, file);
  };

  const lrInstalliert = () => fs.existsSync(LR_APP);
  const lrVersion = () => {
    try {
      return execFileSync('/usr/bin/plutil', ['-extract', 'CFBundleShortVersionString', 'raw', '-o', '-', path.join(LR_APP, 'Contents', 'Info.plist')],
        { encoding: 'utf8', timeout: 3000 }).trim();
    } catch { return ''; }
  };
  const lrLaeuft = () => {
    try { execFileSync('/usr/bin/pgrep', ['-x', 'Adobe Lightroom Classic'], { timeout: 3000, stdio: 'ignore' }); return true; } catch { return false; }
  };
  // Zuletzt geöffneter Katalog laut Lightroom (oder vom Nutzer gewählt).
  const lrKatalog = () => {
    if (prefs.katalog) return prefs.katalog;
    try {
      const p = execFileSync('/usr/bin/defaults', ['read', LR_PREFS_DOMAIN, 'libraryToLoad20'], { encoding: 'utf8', timeout: 3000 }).trim();
      return path.isAbsolute(p) && /\.lrcat$/i.test(p) ? p : null;
    } catch { return null; }
  };
  // „Ändern“ beim Start nur übernehmen, wenn es zum Katalog eine echte Sicherung gibt.
  if (prefs.aendern && !prefs.sicherungen[lrKatalog()]) { prefs.aendern = false; prefs.loeschen = false; prefs.freigabe = null; }
  const katalogOffen = (k) => !!k && (fs.existsSync(`${k}.lock`) || lrLaeuft());

  // ---------- Plugin-Dateien: Soll-Stand und Prüfung ----------
  const hash = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
  function listFiles(root) {
    const out = new Map();
    for (const rel of fs.readdirSync(root, { recursive: true })) {
      if (path.basename(rel) === '.DS_Store') continue;
      if (/^stufe\.txt\.\d+\.tmp$/.test(path.basename(rel))) continue; // Zwischendatei von writeAtomic (gleich weg)
      const f = path.join(root, rel);
      const st = fs.lstatSync(f);
      if (st.isSymbolicLink()) out.set(rel, 'link');
      else if (st.isFile()) out.set(rel, hash(f));
    }
    return out;
  }
  const stufeText = () => [
    '# Von Bertfinity geschrieben. Nicht von Hand ändern: Bertfinity stellt sie sonst wieder her.',
    `stufe=${prefs.an && prefs.aendern ? (prefs.loeschen ? 'loeschen' : 'aendern') : 'lesen'}`,
    ...(prefs.an && prefs.aendern ? [`freigabe=${prefs.freigabe}`] : []),
    ...Object.entries(prefs.sicherungen).filter(([k, v]) => sicherungGueltig(k, v)).map(([k, v]) => `sicherung=${k}|${v}`),
    '',
  ].join('\n');
  let sollCache = null;
  function soll() {
    if (!sollCache) sollCache = listFiles(bundle);
    const m = new Map(sollCache);
    m.set('stufe.txt', crypto.createHash('sha256').update(stufeText()).digest('hex'));
    return m;
  }
  const da = () => fs.existsSync(target) || isLink(target);
  function intakt() {
    try {
      if (fs.lstatSync(target).isSymbolicLink()) return false;
      const ist = listFiles(target);
      const s = soll();
      if (ist.size !== s.size) return false;
      for (const [rel, h] of s) if (ist.get(rel) !== h) return false;
      return true;
    } catch { return false; }
  }
  // Nur stufe.txt weicht ab (alle anderen Dateien wie mitgeliefert)?
  function nurStufeAnders() {
    try {
      if (isLink(target) || isLink(path.join(target, 'stufe.txt'))) return false;
      const ist = listFiles(target);
      ist.delete('stufe.txt');
      const s = soll();
      s.delete('stufe.txt');
      if (ist.size !== s.size) return false;
      for (const [rel, h] of s) if (ist.get(rel) !== h) return false;
      return true;
    } catch { return false; }
  }
  function ensureConfigDir() {
    fs.mkdirSync(configDir, { recursive: true, mode: 0o700 });
    fs.chmodSync(configDir, 0o700);
    try { fs.chmodSync(path.join(configDir, 'token'), 0o600); } catch { /* noch keiner */ }
  }
  // Frische Kopie ins Modules-Verzeichnis; was dort unter unserem Namen liegt, geht vorher in den Papierkorb.
  async function copyPlugin() {
    if (da()) await shell.trashItem(target);
    fs.mkdirSync(modulesDir, { recursive: true });
    fs.cpSync(bundle, target, { recursive: true, errorOnExist: true, force: false });
    writeAtomic(path.join(target, 'stufe.txt'), stufeText(), 0o644);
  }
  const isLink = (p) => { try { return fs.lstatSync(p).isSymbolicLink(); } catch { return false; } };

  // ---------- MCP-Einstellungen für claude ----------
  // loeschen: Lösch-Werkzeuge zeigen (die Sperre selbst sitzt im Plugin: Stufe „loeschen“ + Rückfrage je Aufruf).
  const serverDef = (readOnly, loeschen = false) => ({
    type: 'stdio',
    command: process.execPath,
    args: [serverJs],
    env: {
      ELECTRON_RUN_AS_NODE: '1',
      LIGHTROOM_MCP_TOOLSETS: 'all',
      LIGHTROOM_MCP_READ_ONLY: readOnly ? '1' : '0',
      ...(loeschen && !readOnly ? { BERTFINITY_LR_LOESCHEN: '1' } : {}),
      ...(process.env.BF_LR_CONFIG ? { LIGHTROOM_MCP_TOKEN_PATH: path.join(configDir, 'token') } : {}),
    },
  });
  function writeMcp() {
    try {
      fs.mkdirSync(dataDir, { recursive: true });
      writeAtomic(mcpFile, JSON.stringify({ mcpServers: { ...extraServers(), ...(prefs.an ? { [MCP_NAME]: serverDef(!prefs.aendern, prefs.aendern && prefs.loeschen) } : {}) } }, null, 2));
      if (prefs.an) writeAtomic(mcpLesenFile, JSON.stringify({ mcpServers: { [MCP_NAME]: serverDef(true) } }, null, 2));
      else fs.rmSync(mcpLesenFile, { force: true });
    } catch (err) { console.error('Bertfinity: Lightroom-MCP-Einstellung nicht geschrieben:', err.message); }
  }
  function writeStufe() {
    if (!fs.existsSync(target) || isLink(target) || !verwalter) return;
    try { writeAtomic(path.join(target, 'stufe.txt'), stufeText(), 0o644); } catch (err) { console.error('Bertfinity: stufe.txt:', err.message); }
  }
  function changed() { writeStufe(); writeMcp(); onChange(); }

  // Regeln für claude in den Tabs (rueckfragen.js mischt sie in claude-einstellungen.json):
  // Lese-Werkzeuge ohne Rückfrage; Token, Plugin-Ordner und Einstellungen sind für Claude tabu.
  // Das ist nur eine Bremse: Die echte Sperre sitzt im Plugin und im Dialog in Lightroom.
  function permissions() {
    if (!prefs.an) return null;
    const rel = (p) => (p.startsWith(home + path.sep) ? `~/${path.relative(home, p)}` : `/${p}`);
    const tabu = [configDir, target].map((p) => `${rel(p)}/**`);
    return {
      allow: READ_TOOLS.map((t) => `mcp__${MCP_NAME}__${t}`),
      deny: [
        ...tabu.flatMap((p) => [`Read(${p})`, `Edit(${p})`]),
        `Edit(${rel(prefsFile)})`, `Edit(${rel(mcpFile)})`, `Edit(${rel(mcpLesenFile)})`,
        'Bash(*bertfinity-fotobruecke*)', 'Bash(*BertfinityFotobruecke*)', 'Bash(*58773*)', 'Bash(*58774*)',
      ],
    };
  }

  // ---------- Wer verwaltet das Plugin? ----------
  // Modules- und config-Ordner teilen sich alle Bertfinity-Fassungen eines Benutzers. Nur die Fassung mit der
  // Sperre prüft, repariert, installiert und schaltet aus; sonst streiten zwei Fassungen endlos ums Plugin.
  let verwalter = false;
  let still = false; // erste Prüfung nach Übernahme der Sperre: Abweichung erwartet (andere Fassung/Version), nicht warnen
  let andere = null; // Name des Datenordners der anderen Fassung (für die Anzeige)
  const lebt = (pid) => {
    if (!Number.isInteger(pid) || pid <= 0) return false;
    try { process.kill(pid, 0); } catch (err) { if (err.code !== 'EPERM') return false; }
    // Nummer kann nach einem Absturz an ein fremdes Programm vergeben sein: nur Bertfinity/Electron zählt.
    try {
      const name = execFileSync('/bin/ps', ['-p', String(pid), '-o', 'comm='], { encoding: 'utf8', timeout: 3000 });
      return /Bertfinity|Electron/i.test(name);
    } catch { return false; }
  };
  // Trägt die Sperrdatei noch unsere PID? (Hat sie jemand gelöscht, bewerben wir uns neu.)
  function sperreNochUnser() {
    try { return JSON.parse(fs.readFileSync(lockFile, 'utf8')).pid === process.pid; } catch { return false; }
  }
  function sperren() {
    if (verwalter && sperreNochUnser()) return true;
    verwalter = false;
    try { ensureConfigDir(); } catch { return false; }
    for (let i = 0; i < 2; i++) {
      try {
        const fd = fs.openSync(lockFile, 'wx', 0o600);
        fs.writeSync(fd, JSON.stringify({ pid: process.pid, name: path.basename(dataDir) }));
        fs.closeSync(fd);
        verwalter = true;
        still = true;
        andere = null;
        return true;
      } catch (err) {
        if (err.code !== 'EEXIST') return false;
      }
      let info = null;
      try { info = JSON.parse(fs.readFileSync(lockFile, 'utf8')); } catch { /* kaputt: wie verwaist behandeln */ }
      if (info && info.pid === process.pid) { verwalter = true; return true; }
      if (info && lebt(info.pid)) { andere = typeof info.name === 'string' ? info.name.slice(0, 60) : ''; return false; }
      try { fs.rmSync(lockFile, { force: true }); } catch { return false; } // verwaist (App abgestürzt): übernehmen
    }
    return false;
  }
  function freigeben() {
    if (!verwalter) return;
    verwalter = false;
    try {
      const info = JSON.parse(fs.readFileSync(lockFile, 'utf8'));
      if (info.pid === process.pid) fs.rmSync(lockFile, { force: true });
    } catch { /* schon weg */ }
  }
  process.on('exit', freigeben);
  const verwaltetVonAnderer = () => ({
    ok: false,
    grund: `Die Fotobrücke wird gerade von der anderen Bertfinity-Fassung${andere ? ` („${andere}“)` : ''} verwaltet. `
      + 'Richte sie dort ein oder ändere sie dort, oder beende die andere Fassung und öffne dieses Fenster neu.',
  });

  // ---------- Prüfen und reparieren ----------
  let repairing = false;
  let lastNotice = 0;
  let lastCopy = 0;
  let spaeter = null;
  const notice = () => { if (still) return; if (Date.now() - lastNotice > 60_000) { lastNotice = Date.now(); onRepaired(); } };
  async function verify() {
    if (!prefs.an || repairing || !sperren()) return;
    if (!da() || intakt()) { still = false; return; } // fehlt: Einrichtung zeigt es, nichts von selbst installieren
    repairing = true;
    try {
      if (nurStufeAnders()) {
        // Nur die Stufe verstellt: zurückschreiben genügt, nichts in den Papierkorb.
        writeAtomic(path.join(target, 'stufe.txt'), stufeText(), 0o644);
        console.error('Bertfinity: stufe.txt der Fotobrücke war verändert und wurde zurückgesetzt.');
        notice();
        still = false;
        return;
      }
      // Ganze Kopie höchstens einmal je Minute (sonst füllt ein Dauer-Ändern den Papierkorb); danach erneut prüfen.
      const warten = lastCopy + 60_000 - Date.now();
      if (warten > 0) {
        if (!spaeter) spaeter = setTimeout(() => { spaeter = null; verify().then(watch); }, warten);
        return;
      }
      lastCopy = Date.now();
      await copyPlugin();
      try { ensureConfigDir(); } catch { /* egal */ }
      console.error('Bertfinity: Lightroom-Plugin war verändert und wurde wiederhergestellt.');
      notice();
      still = false;
    } catch (err) {
      console.error('Bertfinity: Lightroom-Plugin nicht wiederhergestellt:', err.message);
    } finally { repairing = false; }
  }
  let watcher = null;
  let timer = null;
  let ersteMeldung = 0;
  function watch() {
    try { watcher?.close(); } catch { /* egal */ }
    watcher = null;
    if (!prefs.an || !verwalter || !fs.existsSync(target)) return;
    try {
      watcher = fs.watch(target, { recursive: true }, () => {
        // Entprellen, aber spätestens 2 s nach der ersten Änderung prüfen (Dauer-Schreiben schiebt sonst endlos auf).
        const jetzt = Date.now();
        if (!timer) ersteMeldung = jetzt;
        clearTimeout(timer);
        timer = setTimeout(() => { timer = null; verify().then(watch); }, Math.max(0, Math.min(400, ersteMeldung + 2000 - jetzt)));
      });
      watcher.on('error', () => { watcher = null; });
    } catch { watcher = null; }
  }
  // Jede Minute: prüfen; hat die andere Fassung aufgehört, übernimmt diese.
  setInterval(() => { verify().then(() => { if (!watcher) watch(); }); }, 60_000).unref?.();

  // ---------- Aktionen der Einrichtung ----------
  function status() {
    const katalog = lrKatalog();
    if (prefs.an) sperren();
    const vorhanden = da();
    return {
      lrInstalliert: lrInstalliert(),
      lrVersion: lrVersion(),
      lrLaeuft: lrLaeuft(),
      an: prefs.an,
      aendern: prefs.an && prefs.aendern,
      loeschen: prefs.an && prefs.aendern && prefs.loeschen,
      pluginDa: vorhanden,
      pluginOk: vorhanden && intakt(),
      verwaltetAnders: !verwalter && andere !== null ? (andere || 'andere Fassung') : null,
      katalog,
      katalogDa: !!katalog && fs.existsSync(katalog),
      sicherung: (katalog && prefs.sicherungen[katalog]) || null,
      modulesDir,
      exportDir,
    };
  }

  async function install() {
    if (!fs.existsSync(bundle) || !fs.existsSync(serverJs)) return { ok: false, grund: 'Die Dateien für Lightroom fehlen in Bertfinity. Bitte Bertfinity neu installieren.' };
    if (!sperren()) return andere !== null ? verwaltetVonAnderer() : { ok: false, grund: 'Bertfinity kann den Ordner ~/.config/bertfinity-fotobruecke nicht anlegen.' };
    try {
      ensureConfigDir();
      prefs.an = true;
      prefs.aendern = false;
      prefs.loeschen = false;
      prefs.freigabe = null;
      lastCopy = Date.now();
      await copyPlugin();
      save();
      changed();
      watch();
      return { ok: true };
    } catch (err) {
      return { ok: false, grund: `Installieren ging nicht: ${err.message}` };
    }
  }

  async function ausschalten() {
    try {
      prefs.an = false;
      prefs.aendern = false;
      prefs.loeschen = false;
      prefs.freigabe = null;
      save();
      try { watcher?.close(); } catch { /* egal */ }
      watcher = null;
      // Das Plugin räumt nur die verwaltende Fassung weg (sonst bliebe die andere ohne Plugin).
      if (verwalter || sperren()) {
        if (da()) await shell.trashItem(target); // was immer unter unserem Namen liegt
        freigeben();
      }
      changed();
      return { ok: true, pluginBleibt: andere !== null && !verwalter };
    } catch (err) {
      changed();
      return { ok: false, grund: `Ausschalten ging nicht ganz: ${err.message}` };
    }
  }

  const stamp = () => {
    const d = new Date();
    const p = (n) => String(n).padStart(2, '0');
    return { tag: `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`, zeit: `${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}` };
  };
  // Kopie des Katalogs neben den Katalog: <Ordner>/Bertfinity-Sicherung-JJJJ-MM-TT/<Name> HH-MM-SS.lrcat.
  // Nur bei geschlossenem Lightroom (sonst wäre die Kopie evtl. halb). Überschreibt nie.
  function sichern(katalog) {
    const { tag, zeit } = stamp();
    // Genug Platz? Auf APFS kostet die Kopie fast nichts (Klon), auf anderen Platten die volle Größe.
    let groesse = fs.statSync(katalog).size;
    for (const ext of ['-wal', '-shm', '-journal']) { try { groesse += fs.statSync(katalog + ext).size; } catch { /* keine */ } }
    const sf = fs.statfsSync(path.dirname(katalog));
    if (sf.bavail * sf.bsize < groesse + 200 * 1024 * 1024) {
      throw new Error(`Auf dem Laufwerk des Katalogs ist zu wenig Platz frei (gebraucht: ${Math.ceil(groesse / 1048576) + 200} MB).`);
    }
    const dir = path.join(path.dirname(katalog), `Bertfinity-Sicherung-${tag}`);
    fs.mkdirSync(dir, { recursive: true });
    const base = path.basename(katalog, path.extname(katalog));
    const dest = path.join(dir, `${base} ${zeit}.lrcat`);
    fs.copyFileSync(katalog, dest, fs.constants.COPYFILE_EXCL | fs.constants.COPYFILE_FICLONE);
    // Reste eines nicht sauber beendeten Lightroom gehören zur Datenbank: mitnehmen.
    for (const ext of ['-wal', '-shm', '-journal']) {
      if (fs.existsSync(katalog + ext)) fs.copyFileSync(katalog + ext, dest + ext, fs.constants.COPYFILE_EXCL);
    }
    if (fs.statSync(dest).size !== fs.statSync(katalog).size) throw new Error('Die Kopie ist nicht vollständig.');
    return dest;
  }

  async function setAendern(on) {
    if (!prefs.an) return { ok: false, grund: 'Erst die Verbindung einschalten.' };
    if (!sperren()) return verwaltetVonAnderer();
    if (!on) {
      prefs.aendern = false;
      prefs.loeschen = false;
      prefs.freigabe = null;
      save();
      changed();
      return { ok: true };
    }
    const katalog = lrKatalog();
    if (!katalog || !fs.existsSync(katalog)) return { ok: false, grund: 'Bertfinity findet den Lightroom-Katalog nicht. Wähle ihn mit „Anderer Katalog …“.' };
    if (katalogOffen(katalog)) return { ok: false, grund: 'laeuft' };
    let dest;
    try { dest = sichern(katalog); } catch (err) { return { ok: false, grund: `Die Sicherung des Katalogs ging nicht: ${err.message}` }; }
    prefs.sicherungen[katalog] = dest;
    prefs.aendern = true;
    prefs.loeschen = false;
    prefs.freigabe = crypto.randomBytes(16).toString('hex');
    save();
    changed();
    return { ok: true, sicherung: dest };
  }

  // „Löschen erlauben“: nur zusätzlich zu „Ändern“. Lightroom fragt dann vor jedem einzelnen Löschen nach.
  function setLoeschen(on) {
    if (!prefs.an || !prefs.aendern) return { ok: false, grund: 'Erst „Ändern erlauben“ einschalten.' };
    if (!sperren()) return verwaltetVonAnderer();
    prefs.loeschen = on === true;
    save();
    changed();
    return { ok: true };
  }

  function setKatalog(p) {
    if (p !== null && (typeof p !== 'string' || !path.isAbsolute(p) || !/\.lrcat$/i.test(p) || !fs.existsSync(p))) return false;
    prefs.katalog = p;
    save();
    return true;
  }

  // Beim Start: Ordnerrechte nachziehen, Dateien für claude schreiben, Plugin prüfen.
  if (prefs.an) { try { ensureConfigDir(); } catch { /* egal */ } sperren(); }
  writeMcp();
  verify().then(watch);

  return {
    status, install, ausschalten, setAendern, setLoeschen, setKatalog, permissions,
    // Aus (oder Datei fehlt): die leere, mitgelieferte Liste. So startet claude immer.
    // Die Datei trägt auch den Blender-Connector (extraServers, blender.js); darum hier neu schreiben.
    mcpPath: () => { writeMcp(); return (prefs.an || Object.keys(extraServers()).length) && fs.existsSync(mcpFile) ? mcpFile : keineMcp; },
    refreshMcp: writeMcp,
    mcpLesenPath: () => (prefs.an ? mcpLesenFile : null),
    readTools: () => READ_TOOLS.map((t) => `mcp__${MCP_NAME}__${t}`),
    statusFile: () => prefsFile,
    revealSicherung: () => { const s = status().sicherung; if (s && fs.existsSync(s)) shell.showItemInFolder(s); },
    revealExport: () => { fs.mkdirSync(exportDir, { recursive: true }); shell.openPath(exportDir); },
    lrAppPath: LR_APP,
  };
};
