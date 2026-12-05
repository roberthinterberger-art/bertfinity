// Bertfinity – Updates von GitHub (Releases), wie in Spozfinder.
//
// Sicherheit: Eine geladene App wird nur eingesetzt, wenn sie mit DEMSELBEN Zertifikat signiert ist
// wie die laufende (Designated Requirement der laufenden App, geprüft mit codesign). So kann ein
// untergeschobenes Release nichts ausrichten. Diese Prüfung nie entfernen oder lockern.
// Die alte App kommt in den Papierkorb, nicht weg.
const { app, dialog, shell, net } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { execFile, execFileSync, spawn } = require('node:child_process');

const REPO = 'roberthinterberger-art/bertfinity';
const RELEASES_PAGE = `https://github.com/${REPO}/releases`;
const ZIP_NAME = 'Bertfinity.zip';
const BUNDLE_ID = 'com.bertfinity.app';
const DAY = 20 * 3600 * 1000;
// Testhilfe: prüft sofort (ohne Tages-Sperre) und installiert ohne Rückfrage. Signaturprüfung gilt trotzdem.
const AUTO = process.env.BF_UPDATE_AUTOINSTALL === '1';

const log = (...a) => console.log('Bertfinity-Update:', ...a);
const run = (tool, args) => new Promise((resolve, reject) => {
  execFile(tool, args, { maxBuffer: 4 << 20 }, (err, stdout, stderr) =>
    (err ? reject(Object.assign(err, { stderr: String(stderr) })) : resolve({ stdout: String(stdout), stderr: String(stderr) })));
});
class UpdateError extends Error {}

/** „1.10“ > „1.9“, „1.2.1“ > „1.2“ */
function isNewer(a, b) {
  const parts = (s) => String(s).split('.').map((x) => parseInt(x, 10) || 0);
  const pa = parts(a), pb = parts(b);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] || 0, y = pb[i] || 0;
    if (x !== y) return x > y;
  }
  return false;
}

module.exports = function createUpdater({ dataDir, getWin, quit }) {
  const prefsFile = path.join(dataDir, 'update.json');
  const readPrefs = () => { try { return JSON.parse(fs.readFileSync(prefsFile, 'utf8')); } catch { return {}; } };
  const writePrefs = (p) => { try { fs.mkdirSync(dataDir, { recursive: true }); fs.writeFileSync(prefsFile, JSON.stringify({ ...readPrefs(), ...p }, null, 2)); } catch { /* egal */ } };
  const enabled = () => readPrefs().enabled !== false;
  let busy = false;

  // Pfad der laufenden .app
  const appPath = () => path.resolve(process.execPath, '..', '..', '..');
  // Version aus der Info.plist der laufenden App, genauso gelesen wie bei der geladenen (verify).
  let myVersion;
  const version = () => {
    if (!myVersion) {
      try {
        myVersion = String(execFileSync('/usr/bin/plutil', ['-extract', 'CFBundleShortVersionString', 'raw', '-o', '-',
          path.join(appPath(), 'Contents', 'Info.plist')])).trim();
      } catch { /* unten */ }
      myVersion = myVersion || app.getVersion();
    }
    return myVersion;
  };

  async function fetchLatest() {
    const res = await net.fetch(`https://api.github.com/repos/${REPO}/releases/latest`, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': `Bertfinity/${version()}` },
    });
    if (res.status === 404) return null; // noch kein Release
    if (!res.ok) throw new UpdateError('GitHub antwortet nicht wie erwartet.');
    const gh = await res.json();
    const asset = (gh.assets || []).find((a) => a.name === ZIP_NAME);
    let zip = null;
    try {
      const u = new URL(asset?.browser_download_url || '');
      if (u.protocol === 'https:' && u.host === 'github.com') zip = u.href;
    } catch { /* kein Anhang */ }
    const tag = String(gh.tag_name || '').replace(/^v/, '');
    return {
      version: tag,
      title: gh.name || `Bertfinity ${tag}`,
      notes: String(gh.body || '').trim(),
      page: /^https:\/\/github\.com\//.test(gh.html_url || '') ? gh.html_url : RELEASES_PAGE,
      zip,
    };
  }

  /** Grund, warum sich diese App nicht selbst austauschen kann – null, wenn sie es kann. */
  function blocker(r) {
    if (!r.zip) return 'Zu dieser Version gibt es keine fertige App zum Laden.';
    const current = appPath();
    if (/\/AppTranslocation\/|^\/Volumes\//.test(current)) return 'Bertfinity läuft nicht aus dem Ordner „Programme“. Bitte zuerst dorthin ziehen.';
    // Selbst gebaute App (dist/mac-arm64/Bertfinity.app im Projekt): neu bauen statt austauschen.
    const project = path.resolve(current, '..', '..', '..');
    try {
      if (JSON.parse(fs.readFileSync(path.join(project, 'package.json'), 'utf8')).name === 'bertfinity') {
        return 'Diese App ist selbst gebaut. Hol dir den neuen Stand mit git pull und baue sie mit npm run dist neu.';
      }
    } catch { /* kein Projekt */ }
    try { fs.accessSync(path.dirname(current), fs.constants.W_OK); } catch {
      return `Bertfinity darf den Ordner „${path.basename(path.dirname(current))}“ nicht ändern.`;
    }
    return null;
  }

  /** Gleiche App, neuere Version, gültig signiert mit demselben Zertifikat wie die laufende App. */
  async function verify(newApp) {
    const plist = path.join(newApp, 'Contents', 'Info.plist');
    const read = async (key) => (await run('/usr/bin/plutil', ['-extract', key, 'raw', '-o', '-', plist])).stdout.trim();
    if (await read('CFBundleIdentifier') !== BUNDLE_ID) throw new UpdateError('In der Zip ist keine Bertfinity-App.');
    const v = await read('CFBundleShortVersionString');
    if (!isNewer(v, version())) throw new UpdateError(`Die geladene App (Version ${v || '?'}) ist nicht neuer als diese (${version()}).`);
    let req;
    try {
      const { stdout, stderr } = await run('/usr/bin/codesign', ['-d', '-r-', appPath()]);
      req = ((stdout + stderr).match(/^designated => (.+)$/m) || [])[1];
    } catch { /* unten */ }
    // Ad-hoc-signierte Apps haben nur eine Prüfsumme als Anforderung – damit passt nie eine neue Version.
    if (!req || /^cdhash /.test(req)) throw new UpdateError('Die Signatur dieser App ließ sich nicht lesen.');
    try {
      await run('/usr/bin/codesign', ['--verify', '--deep', '--strict', `-R=${req}`, newApp]);
    } catch {
      throw new UpdateError('Die geladene App ist nicht mit demselben Zertifikat signiert wie diese. Aus Sicherheitsgründen wird sie nicht eingesetzt – bitte von Hand von der GitHub-Seite laden.');
    }
  }

  async function install(r) {
    const win = getWin();
    const progress = (p) => { if (win && !win.isDestroyed()) win.setProgressBar(p); };
    const current = appPath();
    // Arbeitsordner auf demselben Volume wie die App, damit das Verschieben klappt.
    const work = fs.mkdtempSync(path.join(path.dirname(current), '.bertfinity-update-'));
    let keepWork = false;
    try {
      log(`Lade ${r.version} …`);
      progress(2); // unbestimmt
      const res = await net.fetch(r.zip);
      if (!res.ok) throw new UpdateError('Download fehlgeschlagen.');
      const zipFile = path.join(work, ZIP_NAME);
      const total = Number(res.headers.get('content-length')) || 0;
      const out = fs.createWriteStream(zipFile);
      let got = 0;
      for await (const chunk of res.body) {
        got += chunk.length;
        if (total) progress(got / total);
        if (!out.write(chunk)) await new Promise((ok) => out.once('drain', ok));
      }
      await new Promise((ok, bad) => out.end((e) => (e ? bad(e) : ok())));

      log('Packe aus und prüfe die Signatur …');
      progress(2);
      const unpacked = path.join(work, 'neu');
      try { await run('/usr/bin/ditto', ['-x', '-k', zipFile, unpacked]); } catch { throw new UpdateError('Auspacken fehlgeschlagen.'); }
      const newApp = [path.join(unpacked, 'Bertfinity.app'), path.join(unpacked, 'Bertfinity', 'Bertfinity.app')].find((p) => fs.existsSync(p));
      if (!newApp) throw new UpdateError('In der Zip ist keine Bertfinity-App.');
      await verify(newApp);

      log('Tausche aus …');
      // Alte App erst zur Seite (gleiches Volume, sofort), dann die neue an ihren Platz.
      fs.mkdirSync(path.join(work, 'alt'));
      const old = path.join(work, 'alt', path.basename(current));
      fs.renameSync(current, old);
      try {
        fs.renameSync(newApp, current);
      } catch (e) {
        fs.renameSync(old, current); // alte App zurück
        throw new UpdateError(`Austausch fehlgeschlagen: ${e.message}`);
      }
      keepWork = true; // ab hier liegt die alte App im Arbeitsordner: nie einfach löschen
      try {
        await shell.trashItem(old);
        fs.rmSync(work, { recursive: true, force: true });
      } catch { log(`Alte App bleibt unter ${old}`); }
      // Neue App starten, sobald diese beendet ist. Feste Befehlszeile, Prozessnummer und Pfad nur als $1/$2.
      // „open -n“, sonst holt macOS nur eine andere laufende Kopie nach vorn.
      spawn('/bin/sh', ['-c', 'while /bin/kill -0 "$1" 2>/dev/null; do /bin/sleep 0.2; done; /usr/bin/open -n "$2"',
        'bertfinity-update', String(process.pid), current], { detached: true, stdio: 'ignore' }).unref();
      log('Fertig, starte neu.');
      quit();
    } catch (e) {
      if (!keepWork) fs.rmSync(work, { recursive: true, force: true });
      progress(-1);
      log('FEHLER:', e.message);
      throw e;
    }
  }

  async function offer(r) {
    const win = getWin();
    const why = blocker(r);
    const detail = [
      `Du hast Version ${version()}.`,
      r.notes && `\nNeu:\n${r.notes.length > 1200 ? `${r.notes.slice(0, 1200)} …` : r.notes}`,
      why ? `\n${why}` : '\nBertfinity lädt die neue Version, prüft die Signatur, legt die alte App in den Papierkorb und startet neu. Laufende Sitzungen in den Tabs werden dabei beendet.',
    ].filter(Boolean).join('\n');
    const buttons = why ? ['Downloadseite öffnen', 'Später', 'Diese Version überspringen'] : ['Jetzt aktualisieren', 'Später', 'Diese Version überspringen'];
    const { response } = await dialog.showMessageBox(win, { type: 'info', message: `${r.title} ist da`, detail, buttons, defaultId: 0, cancelId: 1 });
    if (response === 2) return writePrefs({ skipped: r.version });
    if (response !== 0) return;
    if (why) return shell.openExternal(r.page);
    await installWithErrors(r);
  }

  async function installWithErrors(r) {
    try { await install(r); } catch (e) {
      const { response } = await dialog.showMessageBox(getWin(), {
        type: 'warning', message: 'Update hat nicht geklappt', detail: e instanceof UpdateError ? e.message : String(e.message || e),
        buttons: ['Downloadseite öffnen', 'Schließen'], defaultId: 0, cancelId: 1,
      });
      if (response === 0) shell.openExternal(r.page);
    }
  }

  /** Über das Menü: immer prüfen und Ergebnis zeigen. */
  async function checkNow() {
    if (busy) return;
    busy = true;
    try {
      const r = await fetchLatest();
      writePrefs({ lastCheck: Date.now() });
      if (r && isNewer(r.version, version())) return await offer(r);
      await dialog.showMessageBox(getWin(), { type: 'info', message: 'Bertfinity ist aktuell', detail: `Du hast die neueste Version (${version()}).` });
    } catch (e) {
      await dialog.showMessageBox(getWin(), { type: 'warning', message: 'Konnte nicht bei GitHub nachsehen', detail: String(e.message || e) });
    } finally { busy = false; }
  }

  /** Beim Start: höchstens einmal am Tag, nur wenn eingeschaltet. Fehler bleiben still. */
  async function checkIfDue() {
    if (!app.isPackaged || process.env.BF_SNAPSHOT || busy) return;
    const p = readPrefs();
    if (!AUTO && (!enabled() || Date.now() - (p.lastCheck || 0) < DAY)) return;
    busy = true;
    try {
      const r = await fetchLatest();
      writePrefs({ lastCheck: Date.now() });
      if (!r || !isNewer(r.version, version())) return log('aktuell');
      log(`Version ${r.version} verfügbar`);
      if (AUTO) return await install(r);
      if (r.version !== p.skipped) await offer(r);
    } catch (e) { log('Prüfen fehlgeschlagen:', e.message); } finally { busy = false; }
  }

  return {
    checkNow,
    checkIfDue,
    enabled,
    setEnabled: (on) => writePrefs({ enabled: !!on }),
  };
};

module.exports.isNewer = isNewer;
