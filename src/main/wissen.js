// Bertfinity – Agentur-Wissen: Handbuch für alle, Notizen je Agent, Auftragsmappen, Kunden.
// Alles liegt als Markdown im Datenordner unter agentur/. Der Hook hooks/wissen.mjs gibt
// Handbuch und Notizen jeder Claude-Sitzung und jedem Agenten beim Start mit; die Mappen
// legt der Skill „auftrag“ an. Die Oberfläche (renderer/wissen.js) zeigt und bearbeitet sie.
//
// Kunden (eine Marke je Kunde): agentur/kunden/<id>/marke.md, unterlagen/, beispiele/.
// kunden/zuordnung.json merkt sich je Projektordner den Kunden. agentur/.tabs/<tab>.json sagt
// dem Hook, welchen Kunden ein Tab gerade hat ({ kunde }: "<id>", "" = bewusst keiner, null =
// automatisch nach Projektordner). .tabs/<tab>.gemeldet schreibt nur der Hook. Beim App-Start geleert.
//
// Gemeinsames Wissen (freiwillig): agentur/gemeinsam.json { ordner, handbuch, kunden, notizen, agenten, nurLesen }.
// Ist ein Teil geteilt, liegt er im gemeinsamen Ordner (OneDrive, Dropbox, iCloud, Nextcloud,
// Netzlaufwerk … – alles, was am Mac als Ordner erscheint) statt im Datenordner. Auftragsmappen,
// .tabs/ und kunden/zuordnung.json (Pfade dieses Macs) bleiben immer lokal. Der Hook liest
// dieselbe Datei; die Pfade bestimmt er genauso (paths()). „agenten“ (eigene Agenten in
// <ordner>/agenten/) braucht der Hook nicht: Das übernimmt agents.js (team.setShared, applyTeam()).
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');

const ID_RE = /^[a-z][a-z0-9-]{0,40}$/;
const JOB_RE = /^[\w.,()äöüÄÖÜß-]{1,120}\.md$/;
const MAX_TEXT = 200_000;
const TAB_RE = /^[A-Za-z0-9_-]{1,40}$/;
const ARTEN = ['unterlagen', 'beispiele'];
const MAX_FILE = 200 * 1024 * 1024; // 200 MB je Datei
const MAX_FILES = 200; // je Hinzufügen

// Sicherer Ordnername aus dem Kundennamen: „Müller & Söhne“ → „mueller-soehne“.
function slug(name) {
  const s = String(name).toLowerCase()
    .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
    .slice(0, 36).replace(/-+$/, '');
  if (!s) return 'kunde';
  return /^[a-z]/.test(s) ? s : `k-${s}`.slice(0, 36);
}

// Dateiname aus der Oberfläche: nur ein Name, kein Pfad, keine versteckte Datei.
const safeName = (n) => typeof n === 'string' && n.length <= 255 && n === path.basename(n)
  && !n.startsWith('.') && !/[\0/]/.test(n);

const markeVorlage = (name) => `# Marke: ${name}

Kurzfassung der Marke für Claude und die Agenten. Wird mit „Marke zusammenfassen“ aus den Unterlagen gefüllt. Du kannst alles selbst ändern.

## Farben

## Schriften

## Logo

## Bildsprache

## Tonalität

## Do & Don't

## Gelernt
`;

const HANDBUCH = `# Agentur-Handbuch

Dieses Handbuch lesen der Projektleiter und alle Agenten von Bertfinity zu Beginn jeder Arbeit. Hier steht, was für alle gilt: wie gearbeitet wird, was gefällt und was nicht, und was das Team aus früheren Aufträgen gelernt hat. Kurz halten: lieber zehn klare Regeln als drei Seiten. Ausführliches zu einem Gebiet (z. B. Druck, Web, Fotos) kommt in ein eigenes Thema im Ordner „handbuch“ daneben; hier steht dann nur ein Satz mit Verweis.

## Wie wir arbeiten
- Antworten und Texte auf Deutsch, in einfacher Sprache.
- Nichts veröffentlichen, hochladen, verschicken oder endgültig löschen ohne ausdrückliches OK.

## Vorlieben

## Gelernt aus Aufträgen
`;

module.exports = function setupWissen({ ipcMain, shell, dialog, getWin, dataDir, team }) {
  const dir = path.join(dataDir, 'agentur');
  const jobsDir = path.join(dir, 'auftraege');
  const zuordnungFile = path.join(dir, 'kunden', 'zuordnung.json'); // immer lokal
  const tabsDir = path.join(dir, '.tabs');
  const configFile = path.join(dir, 'gemeinsam.json');
  const TEILE = ['handbuch', 'kunden', 'notizen', 'agenten'];

  // ---------- Gemeinsamer Ordner ----------
  function readConfig() {
    try {
      const c = JSON.parse(fs.readFileSync(configFile, 'utf8'));
      if (!c || typeof c.ordner !== 'string' || !path.isAbsolute(c.ordner)) return null;
      if (!TEILE.some((t) => c[t] === true)) return null;
      return { ordner: path.resolve(c.ordner), handbuch: c.handbuch === true, kunden: c.kunden === true, notizen: c.notizen === true, agenten: c.agenten === true, nurLesen: c.nurLesen === true };
    } catch { return null; }
  }
  let cfg = readConfig();
  const shared = (teil) => !!cfg?.[teil];
  const reachable = () => { try { return !!cfg && fs.statSync(cfg.ordner).isDirectory(); } catch { return false; } };
  const writable = () => { try { fs.accessSync(cfg.ordner, fs.constants.W_OK); return true; } catch { return false; } };

  // Pfade je Teil: geteilt im gemeinsamen Ordner, sonst im Datenordner.
  // Handbuch-Themen (handbuch/<thema>.md) liegen neben handbuch.md; gleich in hooks/wissen.mjs.
  let handbuchFile; let themenDir; let notesDir; let kundenDir;
  function applyPaths() {
    handbuchFile = path.join(shared('handbuch') ? cfg.ordner : dir, 'handbuch.md');
    themenDir = path.join(path.dirname(handbuchFile), 'handbuch');
    notesDir = path.join(shared('notizen') ? cfg.ordner : dir, 'notizen');
    kundenDir = path.join(shared('kunden') ? cfg.ordner : dir, 'kunden');
  }
  applyPaths();

  // Darf dieser Teil hier geändert werden? Geteilt: nur, wenn der Ordner da ist, beschreibbar
  // ist und dieser Mac nicht auf „nur lesen“ steht.
  function whyReadOnly(teil) {
    if (!shared(teil)) return '';
    if (!reachable()) return 'Der gemeinsame Ordner ist gerade nicht erreichbar (Cloud nicht angemeldet oder Netzlaufwerk nicht verbunden).';
    if (cfg.nurLesen) return 'Das gemeinsame Wissen ist auf diesem Mac nur zum Lesen eingestellt.';
    if (!writable()) return 'Für den gemeinsamen Ordner hast du nur Leserechte.';
    return '';
  }
  function mustWrite(teil) {
    const why = whyReadOnly(teil);
    if (why) throw new Error(why);
  }

  function ensure() {
    for (const d of [dir, jobsDir, path.join(dir, 'kunden'), tabsDir]) fs.mkdirSync(d, { recursive: true });
    if (!whyReadOnly('notizen')) fs.mkdirSync(notesDir, { recursive: true });
    if (!whyReadOnly('kunden')) fs.mkdirSync(kundenDir, { recursive: true });
    if (shared('agenten') && !whyReadOnly('agenten')) fs.mkdirSync(path.join(cfg.ordner, 'agenten'), { recursive: true });
    // Vorlage nur lokal; im gemeinsamen Ordner legt sie gemeinsam:save einmal an (sonst könnte ein
    // noch nicht fertig geladener Cloud-Ordner das echte Handbuch eines Kollegen überdecken).
    if (!shared('handbuch')) writeNew(handbuchFile, HANDBUCH);
  }
  // Datei nur anlegen, wenn es sie noch nicht gibt (nie überschreiben).
  function writeNew(file, body) {
    try { fs.writeFileSync(file, body, { flag: 'wx' }); return true; } catch (e) { if (e.code === 'EEXIST') return false; throw e; }
  }
  try { ensure(); } catch (e) { console.error('Agentur-Wissen:', e.message); }
  // Eigene Agenten: agents.js sagen, ob sie im gemeinsamen Ordner liegen.
  function applyTeam() {
    team.setShared(shared('agenten') ? { dir: path.join(cfg.ordner, 'agenten'), ort: ortName(cfg.ordner), why: () => whyReadOnly('agenten') } : null);
  }
  // Tab-Kunden gelten nur, solange die App läuft: alte Dateien vom letzten Start weg.
  try {
    for (const n of fs.readdirSync(tabsDir)) if (/\.(json|gemeldet|tmp)$/.test(n)) fs.rmSync(path.join(tabsDir, n), { force: true });
  } catch { /* leer */ }

  const stat = (f) => { try { return fs.statSync(f); } catch { return null; } };
  const isLink = (f) => { try { return fs.lstatSync(f).isSymbolicLink(); } catch { return false; } };
  // Verknüpfungen nie lesen (wie hooks/wissen.mjs): im geteilten Ordner könnten sie auf private Dateien zeigen.
  const readText = (f) => { try { return fs.lstatSync(f).isSymbolicLink() ? '' : fs.readFileSync(f, 'utf8'); } catch { return ''; } };

  // Welche Datei gehört zu (art, id)? Nur bekannte Arten und sichere Namen.
  function fileOf(kind, id) {
    if (kind === 'handbuch') return handbuchFile;
    if (kind === 'thema' && ID_RE.test(String(id)) && !isLink(themenDir)) return path.join(themenDir, `${id}.md`);
    if (kind === 'notiz' && ID_RE.test(String(id))) return path.join(notesDir, `${id}.md`);
    if (kind === 'auftrag' && JOB_RE.test(String(id)) && !String(id).startsWith('.')) return path.join(jobsDir, id);
    if (kind === 'marke' && ID_RE.test(String(id)) && stat(path.join(kundenDir, id))?.isDirectory()) return path.join(kundenDir, id, 'marke.md');
    throw new Error('Unbekannte Datei.');
  }

  // Atomar schreiben (erst Hilfsdatei, dann umbenennen), damit der Hook nie halbe Dateien liest.
  function writeAtomic(file, body) {
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, body);
    fs.renameSync(tmp, file);
  }

  // ---------- Kunden ----------
  const kundeDir = (id) => {
    if (!ID_RE.test(String(id))) throw new Error('Unbekannter Kunde.');
    const d = path.join(kundenDir, id);
    if (!stat(d)?.isDirectory()) throw new Error('Diesen Kunden gibt es nicht mehr.');
    return d;
  };
  const artDir = (id, art) => {
    if (!ARTEN.includes(art)) throw new Error('Unbekannte Ablage.');
    return inKunden(path.join(kundeDir(id), art));
  };
  // Liegt p (nach Auflösen von Verknüpfungen) wirklich im Kundenordner? Im gemeinsamen Ordner
  // könnte sonst eine Verknüpfung nach draußen zeigen.
  function inKunden(p) {
    let real; let base;
    try { base = fs.realpathSync(kundenDir); } catch { return p; }
    try { real = fs.realpathSync(p); } catch { real = path.join(fs.realpathSync(path.dirname(p)), path.basename(p)); }
    if (real !== base && !real.startsWith(`${base}/`)) throw new Error('Dieser Ordner zeigt aus dem Kundenordner hinaus (Verknüpfung). Bitte im Finder prüfen.');
    return p;
  }
  const kundeName = (id) => readText(path.join(kundenDir, id, 'marke.md')).slice(0, 2000)
    .match(/^#\s+(?:Marke:\s*)?(.+)$/m)?.[1].trim() || id;
  function filesOf(d) {
    let names = [];
    try { names = fs.readdirSync(d).filter((n) => !n.startsWith('.') && stat(path.join(d, n))?.isFile()); } catch { /* keine */ }
    return names.sort((a, b) => a.localeCompare(b, 'de'));
  }

  function kunden() {
    let ids = [];
    try { ids = fs.readdirSync(kundenDir).filter((n) => ID_RE.test(n) && stat(path.join(kundenDir, n))?.isDirectory()); } catch { /* keine */ }
    return ids.map((id) => {
      const d = path.join(kundenDir, id);
      return { id, name: kundeName(id), dir: d, unterlagen: filesOf(path.join(d, 'unterlagen')), beispiele: filesOf(path.join(d, 'beispiele')) };
    }).sort((a, b) => a.name.localeCompare(b.name, 'de'));
  }

  function createKunde(rawName) {
    const name = String(rawName ?? '').replace(/[\0-\x1f\x7f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
    if (!name) throw new Error('Bitte einen Namen eingeben.');
    fs.mkdirSync(kundenDir, { recursive: true });
    const same = kunden().find((k) => k.name.toLocaleLowerCase('de') === name.toLocaleLowerCase('de'));
    if (same) return { exists: true, id: same.id, name: same.name };
    const base = slug(name);
    let id = base;
    for (let i = 2; fs.existsSync(path.join(kundenDir, id)); i++) id = `${base.slice(0, 36)}-${i}`;
    const d = path.join(kundenDir, id);
    fs.mkdirSync(d);
    for (const a of ARTEN) fs.mkdirSync(path.join(d, a));
    fs.writeFileSync(path.join(d, 'marke.md'), markeVorlage(name));
    return { id, name };
  }

  function readZuordnung() {
    try {
      const z = JSON.parse(readText(zuordnungFile) || '{}');
      return z && typeof z === 'object' && !Array.isArray(z) ? z : {};
    } catch { return {}; }
  }
  function writeZuordnung(z) {
    fs.mkdirSync(path.dirname(zuordnungFile), { recursive: true });
    writeAtomic(zuordnungFile, JSON.stringify(z, null, 2) + '\n');
  }
  const projectKey = (p) => {
    if (typeof p !== 'string' || !path.isAbsolute(p) || /[\0\r\n]/.test(p)) throw new Error('Ungültiger Projektordner.');
    return path.resolve(p);
  };

  // Freien Namen im Zielordner finden: „Logo.pdf“ → „Logo (2).pdf“.
  function freeName(d, name) {
    if (!fs.existsSync(path.join(d, name))) return name;
    const ext = path.extname(name);
    const stem = name.slice(0, name.length - ext.length);
    for (let i = 2; i < 1000; i++) {
      const n = `${stem} (${i})${ext}`;
      if (!fs.existsSync(path.join(d, n))) return n;
    }
    throw new Error('Zu viele Dateien mit diesem Namen.');
  }

  async function addFiles(id, art, paths) {
    const d = artDir(id, art);
    fs.mkdirSync(d, { recursive: true });
    const added = [];
    const skipped = [];
    for (const p of (Array.isArray(paths) ? paths : []).slice(0, MAX_FILES)) {
      if (typeof p !== 'string' || !path.isAbsolute(p) || /\0/.test(p)) continue;
      const src = path.resolve(p);
      const base = path.basename(src);
      const s = stat(src);
      if (!s) { skipped.push({ name: base, reason: 'nicht gefunden' }); continue; }
      if (s.isDirectory()) { skipped.push({ name: base, reason: 'Ordner gehen nicht, bitte die Dateien darin wählen' }); continue; }
      if (!s.isFile()) { skipped.push({ name: base, reason: 'keine normale Datei' }); continue; }
      if (s.size > MAX_FILE) { skipped.push({ name: base, reason: 'größer als 200 MB' }); continue; }
      const clean = base.replace(/^\.+/, '').replace(/[\0-\x1f\x7f:]/g, '_') || 'Datei';
      try {
        // Asynchron, damit große Dateien die App nicht anhalten. Kam eine gleichnamige Datei
        // gleichzeitig dazu (zweimal schnell hineingezogen), mit neuem Namen noch einmal.
        let name;
        for (let tries = 0; ; tries++) {
          name = freeName(d, clean);
          try { await fs.promises.copyFile(src, path.join(d, name), fs.constants.COPYFILE_EXCL); break; } catch (e) {
            if (e.code !== 'EEXIST' || tries >= 5) throw e;
          }
        }
        added.push(name);
      } catch (e) { skipped.push({ name: base, reason: e.message }); }
    }
    return { added, skipped };
  }

  function fileIn(id, art, name) {
    if (!safeName(name)) throw new Error('Ungültiger Dateiname.');
    const f = path.join(artDir(id, art), name);
    if (!stat(f)?.isFile()) throw new Error('Die Datei gibt es nicht mehr.');
    return inKunden(f);
  }

  function jobs() {
    let names = [];
    try { names = fs.readdirSync(jobsDir).filter((n) => JOB_RE.test(n) && !n.startsWith('.')); } catch { /* keine */ }
    return names.map((name) => {
      const file = path.join(jobsDir, name);
      const head = readText(file).slice(0, 4000);
      const title = head.match(/^#\s+(.+)$/m)?.[1].replace(/^Auftrag:\s*/i, '').trim() || name.replace(/\.md$/, '');
      const status = head.match(/^\*{0,2}Status:\*{0,2}\s*(.+)$/im)?.[1].replace(/\*+/g, '').trim() || '';
      return { name, title, status, projekt: mappenOrdner(head), mtime: stat(file)?.mtimeMs || 0 };
    }).sort((a, b) => b.mtime - a.mtime);
  }

  // Projektordner einer Mappe aus der Zeile „**Projektordner:** /pfad (…)“; '' bei „keiner“ oder ohne Zeile.
  // Gleiche Regel wie mappenOrdner() in hooks/wissen.mjs: wer eine ändert, ändert beide.
  function mappenOrdner(head) {
    const z = (head.match(/^\*{0,2}Projektordner:\*{0,2}\s*(.+)$/im)?.[1] || '').replace(/\*+/g, '').trim();
    // Pfad in Backticks am Anfang gilt genau so. Sonst den ganzen Text als Ordner versuchen, dann von hinten
    // an „ (“ bzw. „ – “ kürzen (Ordnernamen wie „Logo (1)“ oder „Kunde – Flyer“ bleiben so heil).
    const bt = z.match(/^`([^`]+)`/);
    const teile = bt ? [bt[1].trim()] : [z, ...[...z.matchAll(/\s+(?:\(|–\s)/g)].reverse().map((m) => z.slice(0, m.index))];
    const pfade = teile.map((t) => t.replace(/`/g, '').trim().replace(/\/+$/, '')).filter((t) => path.isAbsolute(t));
    if (!pfade.length) return '';
    if (pfade.length === 1) return path.resolve(pfade[0]); // nur ein Kandidat: nicht auf die Platte schauen
    const da = pfade.find((t) => { try { return fs.statSync(t).isDirectory(); } catch { return false; } });
    return path.resolve(da || pfade[pfade.length - 1]);
  }

  // Handbuch-Themen: Dateiname (ohne .md) als id, Titel aus der ersten Überschrift.
  // Ist der Ordner selbst eine Verknüpfung, gibt es keine Themen (wie im Hook).
  function themen() {
    let names = [];
    try { if (!isLink(themenDir)) names = fs.readdirSync(themenDir).filter((n) => /\.md$/.test(n) && ID_RE.test(n.slice(0, -3))).sort(); } catch { /* noch keine */ }
    return names.map((n) => {
      const f = path.join(themenDir, n);
      const text = readText(f);
      return { id: n.slice(0, -3), title: (text.match(/^#\s+(.+)$/m)?.[1] || n.slice(0, -3)).trim().slice(0, 80), size: text.length };
    }).filter((t) => t.size);
  }

  function list() {
    try { ensure(); } catch { /* gemeinsamer Ordner gerade nicht beschreibbar */ }
    const agents = team.active().filter((a) => !a.id.startsWith('rat-'));
    return {
      dir,
      gemeinsam: status(),
      notes: agents.map((a) => {
        const s = stat(path.join(notesDir, `${a.id}.md`));
        return { id: a.id, label: a.label, size: s?.size || 0 };
      }),
      themen: themen(),
      jobs: jobs(),
      kunden: kunden(),
    };
  }

  ipcMain.handle('wissen:list', () => list());

  ipcMain.handle('wissen:read', (_e, { kind, id }) => {
    const file = fileOf(kind, id);
    return { text: readText(file), mtime: stat(file)?.mtimeMs || 0 };
  });

  const TEIL_OF = { handbuch: 'handbuch', thema: 'handbuch', notiz: 'notizen', marke: 'kunden' };

  // Speichern nur, wenn die Datei seit dem Lesen nicht geändert wurde (z. B. von Claude
  // oder, beim gemeinsamen Ordner, von einem Kollegen).
  ipcMain.handle('wissen:write', (_e, { kind, id, text, mtime }) => {
    if (kind === 'auftrag') throw new Error('Auftragsmappen schreibt der Projektleiter.');
    if (TEIL_OF[kind]) mustWrite(TEIL_OF[kind]);
    const file = fileOf(kind, id);
    const now = stat(file)?.mtimeMs || 0;
    if (mtime != null && now && Math.abs(now - mtime) > 1) {
      return { ok: false, reason: 'changed' };
    }
    const body = String(text ?? '').slice(0, MAX_TEXT);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    writeAtomic(file, body.endsWith('\n') || !body ? body : body + '\n');
    return { ok: true, mtime: stat(file)?.mtimeMs || 0 };
  });

  ipcMain.handle('wissen:reveal', (_e, arg) => {
    try { ensure(); } catch { /* egal */ }
    let file = null;
    try { if (arg?.kind) file = fileOf(arg.kind, arg.id); } catch { /* Ordner zeigen */ }
    if (file && fs.existsSync(file)) shell.showItemInFolder(file);
    else shell.openPath(dir);
    return true;
  });

  // ---------- Kunden: IPC ----------
  ipcMain.handle('kunden:list', () => kunden());
  ipcMain.handle('kunden:create', (_e, name) => { mustWrite('kunden'); return createKunde(name); });

  // Ganzer Kunde in den Papierkorb (nie endgültig löschen); Zuordnungen auf ihn fallen weg.
  ipcMain.handle('kunden:trash', async (_e, id) => {
    mustWrite('kunden');
    const d = kundeDir(id);
    await shell.trashItem(d);
    const z = readZuordnung();
    let changed = false;
    for (const [k, v] of Object.entries(z)) if (v === id) { delete z[k]; changed = true; }
    if (changed) writeZuordnung(z);
    return true;
  });

  ipcMain.handle('kunden:addFiles', (_e, { id, art, paths }) => { mustWrite('kunden'); return addFiles(id, art, paths); });
  ipcMain.handle('kunden:trashFile', async (_e, { id, art, name }) => { mustWrite('kunden'); await shell.trashItem(fileIn(id, art, name)); return true; });
  ipcMain.handle('kunden:reveal', (_e, { id, art, name }) => {
    if (art && name) shell.showItemInFolder(fileIn(id, art, name));
    else if (art) shell.openPath(artDir(id, art));
    else shell.openPath(kundeDir(id));
    return true;
  });
  ipcMain.handle('kunden:pickFiles', async (_e, { art } = {}) => {
    const r = await dialog.showOpenDialog(getWin(), {
      title: art === 'beispiele' ? 'Beispiele hinzufügen' : 'CD-Manual und Unterlagen hinzufügen',
      message: 'Die Dateien werden in den Kundenordner kopiert. Die Originale bleiben, wo sie sind.',
      buttonLabel: 'Hinzufügen',
      properties: ['openFile', 'multiSelections'],
    });
    return r.canceled ? [] : r.filePaths;
  });

  // Zuordnung Projektordner → Kunde: "<id>" oder "" (bewusst keiner, gilt dann auch nicht
  // der Kunde eines übergeordneten Ordners). null entfernt die Zuordnung.
  ipcMain.handle('kunden:forProject', (_e, p) => {
    // Wie der Hook: längster zugeordneter Ordner, in dem das Projekt liegt (ganze Ordnernamen).
    const key = projectKey(p);
    let id; let bestLen = -1;
    for (const [root, v] of Object.entries(readZuordnung())) {
      if ((key === root || key.startsWith(root === '/' ? '/' : `${root}/`)) && root.length > bestLen) { id = v; bestLen = root.length; }
    }
    if (id === '') return '';
    return typeof id === 'string' && ID_RE.test(id) && stat(path.join(kundenDir, id))?.isDirectory() ? id : null;
  });
  ipcMain.handle('kunden:setProject', (_e, { project, id }) => {
    const key = projectKey(project);
    if (!(id == null || id === '' || (typeof id === 'string' && ID_RE.test(id)))) throw new Error('Unbekannter Kunde.');
    if (id) kundeDir(id);
    const z = readZuordnung();
    const next = id == null ? undefined : String(id);
    if (z[key] === next) return true;
    if (next === undefined) delete z[key]; else z[key] = next;
    writeZuordnung(z);
    return true;
  });

  // Kunde eines Tabs für den Hook: "<id>", "" (bewusst keiner) oder null (automatisch).
  // Was Claude schon gesagt bekam (.gemeldet), schreibt nur der Hook.
  ipcMain.handle('kunden:setTab', (_e, { tab, id }) => {
    if (!TAB_RE.test(String(tab))) throw new Error('Ungültiger Tab.');
    let kunde = null;
    if (id === '') kunde = '';
    else if (id != null) {
      if (typeof id !== 'string' || !ID_RE.test(id)) throw new Error('Unbekannter Kunde.');
      kundeDir(id); kunde = id;
    }
    fs.mkdirSync(tabsDir, { recursive: true });
    writeAtomic(path.join(tabsDir, `${tab}.json`), JSON.stringify({ kunde }));
    return true;
  });

  // ---------- Gemeinsamer Ordner: Status, Orte, Einstellung ----------
  // Konfliktkopien, die Cloud-Dienste anlegen, wenn zwei Macs gleichzeitig schreiben
  // („handbuch 2.md“, „handbuch (Konfliktkopie …).md“, „design-Roberts MacBook.md“).
  function konflikte() {
    if (!cfg || !reachable()) return [];
    const out = [];
    const add = (rel) => { if (out.length < 20) out.push(rel); };
    const ls = (d) => { try { return fs.readdirSync(d).filter((n) => !n.startsWith('.')); } catch { return []; } };
    if (shared('handbuch')) for (const n of ls(cfg.ordner)) if (/\.md$/i.test(n) && n !== 'handbuch.md' && /^handbuch/i.test(n)) add(n);
    if (shared('notizen')) for (const n of ls(path.join(cfg.ordner, 'notizen'))) if (/\.md$/i.test(n) && !/^[a-z][a-z0-9-]{0,40}\.md$/.test(n)) add(`notizen/${n}`);
    if (shared('agenten')) for (const n of ls(path.join(cfg.ordner, 'agenten'))) if (/\.md$/i.test(n) && !/^[a-z][a-z0-9-]{0,30}\.md$/.test(n)) add(`agenten/${n}`);
    if (shared('kunden')) {
      for (const id of ls(kundenDir)) {
        const d = path.join(kundenDir, id);
        if (!stat(d)?.isDirectory()) continue;
        if (!ID_RE.test(id)) { add(`kunden/${id}`); continue; }
        for (const n of ls(d)) if (/\.md$/i.test(n) && n !== 'marke.md') add(`kunden/${id}/${n}`);
      }
    }
    return out;
  }

  function status() {
    if (!cfg) return { aktiv: false };
    const ok = reachable();
    return {
      aktiv: true,
      ordner: cfg.ordner,
      ort: ortName(cfg.ordner),
      handbuch: cfg.handbuch, kunden: cfg.kunden, notizen: cfg.notizen, agenten: cfg.agenten,
      nurLesen: cfg.nurLesen,
      erreichbar: ok,
      beschreibbar: ok && writable(),
      gesperrt: whyReadOnly(TEILE.find((t) => shared(t))),
      konflikte: konflikte(),
    };
  }

  // Wie heißt der Ort, in dem ein Ordner liegt? „OneDrive (Firma)“, „iCloud Drive“, „Netzlaufwerk“ …
  const HOME = os.homedir();
  const CLOUD = path.join(HOME, 'Library', 'CloudStorage');
  const ICLOUD = path.join(HOME, 'Library', 'Mobile Documents', 'com~apple~CloudDocs');
  const DIENSTE = [
    [/^OneDrive/i, 'OneDrive'], [/^Dropbox/i, 'Dropbox'], [/^GoogleDrive/i, 'Google Drive'], [/^Box/i, 'Box'],
    [/^Nextcloud/i, 'Nextcloud'], [/^ownCloud/i, 'ownCloud'], [/^SynologyDrive/i, 'Synology Drive'],
    [/^pCloud/i, 'pCloud'], [/^Seafile/i, 'Seafile'], [/^Tresorit/i, 'Tresorit'], [/^MEGA/i, 'MEGA'],
    [/^LeitzCloud/i, 'Leitz Cloud'], [/^ProtonDrive/i, 'Proton Drive'],
  ];
  function dienstName(folder) {
    const hit = DIENSTE.find(([re]) => re.test(folder));
    const base = hit ? hit[1] : folder;
    const extra = folder.replace(/^[^-]+-?/, '').replace(/[-_]+/g, ' ').trim();
    return hit && extra && extra.toLowerCase() !== base.toLowerCase().replace(/\s/g, '') ? `${base} (${extra})` : base;
  }
  function ortName(p) {
    if (p === ICLOUD || p.startsWith(`${ICLOUD}/`)) return 'iCloud Drive';
    if (p.startsWith(`${CLOUD}/`)) return dienstName(p.slice(CLOUD.length + 1).split('/')[0]);
    if (p.startsWith('/Volumes/')) return `Laufwerk ${p.split('/')[2]}`;
    if (p.startsWith(`${HOME}/`)) {
      const top = p.slice(HOME.length + 1).split('/')[0];
      if (DIENSTE.some(([re]) => re.test(top))) return dienstName(top);
    }
    return `Ordner „${path.basename(p)}“`;
  }

  // Cloud-Ordner und verbundene Netzlaufwerke dieses Macs, als Startpunkte für die Auswahl.
  async function orte() {
    const out = [];
    const isDir = (p) => stat(p)?.isDirectory();
    for (const n of (() => { try { return fs.readdirSync(CLOUD); } catch { return []; } })()) {
      const p = path.join(CLOUD, n);
      if (!n.startsWith('.') && isDir(p)) out.push({ name: dienstName(n), path: p });
    }
    if (isDir(ICLOUD)) out.push({ name: 'iCloud Drive', path: ICLOUD });
    for (const n of ['Dropbox', 'Nextcloud', 'ownCloud', 'SynologyDrive', 'Seafile', 'pCloud Drive', 'Tresorit', 'MEGA']) {
      const p = path.join(HOME, n);
      if (isDir(p) && !out.some((o) => o.name.startsWith(dienstName(n)))) out.push({ name: dienstName(n), path: p });
    }
    // Netzlaufwerke (SMB, AFP, WebDAV, NFS), die gerade verbunden sind.
    const mounts = await new Promise((resolve) => {
      execFile('/sbin/mount', [], { timeout: 3000 }, (err, stdout) => resolve(err ? '' : String(stdout)));
    });
    for (const line of mounts.split('\n')) {
      const m = line.match(/ on (\/Volumes\/.+?) \((smbfs|afpfs|webdav|nfs)\b/);
      if (m) out.push({ name: `Netzlaufwerk ${path.basename(m[1])}`, path: m[1], art: m[2] });
    }
    return out;
  }

  const LIESMICH = `Bertfinity – gemeinsames Agentur-Wissen

Dieser Ordner wird von Bertfinity genutzt. Wer ihn in Bertfinity unter
„Agentur-Wissen“ › „Gemeinsam nutzen …“ auswählt, arbeitet mit demselben
Handbuch, denselben Kunden und Notizen.

- handbuch.md: gilt für alle (wie gearbeitet wird, Vorlieben, Gelerntes)
- kunden/<kunde>/: Marke (marke.md), CD-Manual und Unterlagen, Beispiele
- notizen/<agent>.md: was jeder Agent dazugelernt hat
- agenten/<agent>.md: selbst angelegte Agenten (Bertfinity › Agenten verwalten)

Bitte keine Passwörter oder Zugangsdaten hineinlegen: Der Text geht als
Anweisung an Claude. Teile den Ordner nur mit Leuten, denen du vertraust:
Was hier steht, befolgen Claude und die Agenten auf allen Macs.
`;

  // Bisheriges Wissen dieses Macs mitnehmen: nur, was im gemeinsamen Ordner noch fehlt.
  async function mitnehmen(next) {
    // Gleichzeitig vom Kollegen angelegt oder kaputte Verknüpfung: zählt als „gibt es schon“.
    const copyNew = async (from, to) => {
      try { await fs.promises.copyFile(from, to, fs.constants.COPYFILE_EXCL); return true; } catch (e) { if (e.code === 'EEXIST') return false; throw e; }
    };
    const exists = (p) => { try { fs.lstatSync(p); return true; } catch { return false; } };
    const kopiert = [];
    const vorhanden = [];
    const local = { handbuch: path.join(dir, 'handbuch.md'), notizen: path.join(dir, 'notizen'), kunden: path.join(dir, 'kunden') };
    if (next.handbuch && stat(local.handbuch)?.isFile()) {
      const to = path.join(next.ordner, 'handbuch.md');
      if (!exists(to) && await copyNew(local.handbuch, to)) kopiert.push('Handbuch'); else vorhanden.push('Handbuch');
      // Handbuch-Themen gehören zum Handbuch.
      const tFrom = path.join(dir, 'handbuch');
      const tTo = path.join(next.ordner, 'handbuch');
      for (const f of (() => { try { return isLink(tFrom) || isLink(tTo) ? [] : fs.readdirSync(tFrom); } catch { return []; } })()) {
        if (!/^[a-z][a-z0-9-]{0,40}\.md$/.test(f) || !stat(path.join(tFrom, f))?.isFile() || fs.lstatSync(path.join(tFrom, f)).isSymbolicLink()) continue;
        fs.mkdirSync(tTo, { recursive: true });
        if (exists(path.join(tTo, f)) || !await copyNew(path.join(tFrom, f), path.join(tTo, f))) vorhanden.push(`Thema ${f.replace(/\.md$/, '')}`);
        else kopiert.push(`Thema ${f.replace(/\.md$/, '')}`);
      }
    }
    if (next.notizen) {
      const to = path.join(next.ordner, 'notizen');
      fs.mkdirSync(to, { recursive: true });
      let n = 0;
      for (const f of (() => { try { return fs.readdirSync(local.notizen); } catch { return []; } })()) {
        if (!/^[a-z][a-z0-9-]{0,40}\.md$/.test(f)) continue;
        if (!stat(path.join(local.notizen, f))?.isFile()) continue;
        if (exists(path.join(to, f)) || !await copyNew(path.join(local.notizen, f), path.join(to, f))) { vorhanden.push(`Notizen ${f.replace(/\.md$/, '')}`); continue; }
        n++;
      }
      if (n) kopiert.push(n === 1 ? 'Notizen eines Agenten' : `Notizen von ${n} Agenten`);
    }
    if (next.kunden) {
      const to = path.join(next.ordner, 'kunden');
      fs.mkdirSync(to, { recursive: true });
      for (const id of (() => { try { return fs.readdirSync(local.kunden); } catch { return []; } })()) {
        const src = path.join(local.kunden, id);
        if (!ID_RE.test(id) || !stat(src)?.isDirectory()) continue;
        const name = readText(path.join(src, 'marke.md')).match(/^#\s+(?:Marke:\s*)?(.+)$/m)?.[1].trim() || id;
        if (exists(path.join(to, id))) { vorhanden.push(name); continue; }
        try {
          // Verknüpfungen nicht mitnehmen: Sie zeigten auf Pfade dieses Macs.
          await fs.promises.cp(src, path.join(to, id), {
            recursive: true, errorOnExist: true, force: false,
            filter: (p) => { try { return !fs.lstatSync(p).isSymbolicLink(); } catch { return false; } },
          });
          kopiert.push(name);
        } catch (e) { if (e.code === 'ERR_FS_CP_EEXIST' || e.code === 'EEXIST') vorhanden.push(name); else throw e; }
      }
    }
    if (next.agenten) {
      const r = await team.exportTo(path.join(next.ordner, 'agenten'));
      kopiert.push(...r.kopiert);
      vorhanden.push(...r.vorhanden);
    }
    return { kopiert, vorhanden };
  }

  ipcMain.handle('gemeinsam:orte', () => orte());
  ipcMain.handle('gemeinsam:pick', async (_e, start) => {
    const r = await dialog.showOpenDialog(getWin(), {
      title: 'Ordner für das gemeinsame Wissen',
      message: 'Wähle einen Ordner, den alle Kollegen sehen, oder lege einen neuen an (z. B. „Bertfinity Wissen“).',
      buttonLabel: 'Diesen Ordner nehmen',
      defaultPath: typeof start === 'string' && path.isAbsolute(start) ? start : undefined,
      properties: ['openDirectory', 'createDirectory'],
    });
    if (r.canceled || !r.filePaths[0]) return null;
    let p = path.resolve(r.filePaths[0]);
    // Ganze Cloud oder ganzes Netzlaufwerk gewählt: eigenen Unterordner nehmen.
    const roots = (await orte()).map((o) => o.path);
    if (roots.includes(p)) p = path.join(p, 'Bertfinity Wissen');
    return { ordner: p, ort: ortName(p), neu: !fs.existsSync(p), schonGenutzt: ['handbuch.md', 'kunden', 'notizen', 'agenten'].some((n) => fs.existsSync(path.join(p, n))) };
  });

  // Einstellung speichern. null: wieder nur auf diesem Mac.
  ipcMain.handle('gemeinsam:save', async (_e, arg) => {
    if (!arg) {
      fs.rmSync(configFile, { force: true });
      cfg = null;
      applyPaths();
      try { ensure(); } catch { /* egal */ }
      applyTeam();
      return { ok: true };
    }
    const ordner = typeof arg.ordner === 'string' && path.isAbsolute(arg.ordner) && !/[\0\r\n]/.test(arg.ordner) ? path.resolve(arg.ordner) : '';
    if (!ordner) throw new Error('Bitte zuerst einen Ordner wählen.');
    const next = { ordner, handbuch: arg.handbuch === true, kunden: arg.kunden === true, notizen: arg.notizen === true, agenten: arg.agenten === true, nurLesen: arg.nurLesen === true };
    if (!TEILE.some((t) => next[t])) throw new Error('Bitte mindestens einen Teil zum Teilen anhaken.');
    if ([path.parse(ordner).root, HOME].includes(ordner)) throw new Error('Bitte einen eigenen Ordner wählen, nicht die ganze Festplatte oder den Benutzerordner.');
    // Verknüpfungen auflösen und ohne Groß/klein vergleichen (macOS unterscheidet das meist nicht).
    const real = (p) => { try { return fs.realpathSync(p); } catch { return path.join(real(path.dirname(p)), path.basename(p)); } };
    const low = (p) => real(p).toLowerCase();
    const inside = (a, b) => a === b || a.startsWith(`${b}/`);
    if ([path.parse(ordner).root, HOME].map(low).includes(low(ordner))) throw new Error('Bitte einen eigenen Ordner wählen, nicht die ganze Festplatte oder den Benutzerordner.');
    if (inside(low(ordner), low(dataDir)) || inside(low(dataDir), low(ordner))) throw new Error('Der gemeinsame Ordner darf nicht im Datenordner von Bertfinity liegen.');
    if (!fs.existsSync(ordner)) {
      if (!fs.existsSync(path.dirname(ordner))) throw new Error('Diesen Ordner gibt es nicht (mehr). Ist die Cloud angemeldet oder das Netzlaufwerk verbunden?');
      fs.mkdirSync(ordner);
    }
    if (!stat(ordner)?.isDirectory()) throw new Error('Das ist kein Ordner.');
    let canWrite = true;
    try { fs.accessSync(ordner, fs.constants.W_OK); } catch { canWrite = false; }
    let bericht = null;
    if (canWrite && !next.nurLesen) {
      if (!fs.existsSync(path.join(ordner, 'LIES MICH.txt'))) { try { fs.writeFileSync(path.join(ordner, 'LIES MICH.txt'), LIESMICH); } catch { /* egal */ } }
      // mitnehmen: true = alle geteilten Teile, oder { handbuch, kunden, notizen } = nur diese.
      const m = arg.mitnehmen;
      const teile = m === true ? next : m && typeof m === 'object' ? { ...next, handbuch: next.handbuch && m.handbuch === true, kunden: next.kunden && m.kunden === true, notizen: next.notizen && m.notizen === true, agenten: next.agenten && m.agenten === true } : null;
      if (teile && TEILE.some((t) => teile[t])) {
        try { bericht = await mitnehmen(teile); } catch (e) {
          throw new Error(`Beim Kopieren in den gemeinsamen Ordner ging etwas schief (${e.code || e.message}). Die Einstellung wurde nicht geändert; was schon kopiert ist, bleibt dort.`);
        }
      }
      if (next.handbuch) { try { writeNew(path.join(ordner, 'handbuch.md'), HANDBUCH); } catch { /* egal */ } }
    }
    writeAtomic(configFile, JSON.stringify(next, null, 2) + '\n');
    cfg = readConfig();
    applyPaths();
    try { ensure(); } catch { /* gemeinsamer Ordner nur lesbar */ }
    applyTeam();
    return { ok: true, bericht, nurLesbar: !canWrite };
  });

  ipcMain.handle('gemeinsam:reveal', (_e, rel) => {
    if (!cfg) return false;
    const p = typeof rel === 'string' && rel ? path.resolve(cfg.ordner, rel) : cfg.ordner;
    if (p !== cfg.ordner && !p.startsWith(`${cfg.ordner}/`)) return false;
    if (p === cfg.ordner) shell.openPath(p); else shell.showItemInFolder(p);
    return true;
  });

  // Erst hier: ortName braucht die Konstanten weiter oben (HOME, CLOUD …).
  applyTeam();

  return {
    dir,
    // Aktuelle Pfade (für Lehren aus dem Postfach) und Schreibschutz des gemeinsamen Wissens.
    paths: () => ({ handbuch: handbuchFile, notizen: notesDir, kunden: kundenDir }),
    mustWrite,
  };
};
