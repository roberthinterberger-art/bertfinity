// Bertfinity – Agentur-Wissen: Handbuch für alle, Notizen je Agent, Auftragsmappen, Kunden.
// Alles liegt als Markdown im Datenordner unter agentur/. Der Hook hooks/wissen.mjs gibt
// Handbuch und Notizen jeder Claude-Sitzung und jedem Agenten beim Start mit; die Mappen
// legt der Skill „auftrag“ an. Die Oberfläche (renderer/wissen.js) zeigt und bearbeitet sie.
//
// Kunden (eine Marke je Kunde): agentur/kunden/<id>/marke.md, unterlagen/, beispiele/.
// kunden/zuordnung.json merkt sich je Projektordner den Kunden. agentur/.tabs/<tab>.json sagt
// dem Hook, welchen Kunden ein Tab gerade hat ({ kunde }: "<id>", "" = bewusst keiner, null =
// automatisch nach Projektordner). .tabs/<tab>.gemeldet schreibt nur der Hook. Beim App-Start geleert.
const fs = require('node:fs');
const path = require('node:path');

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

Dieses Handbuch lesen der Projektleiter und alle Agenten von Bertfinity zu Beginn jeder Arbeit. Hier steht, was für alle gilt: wie gearbeitet wird, was gefällt und was nicht, und was das Team aus früheren Aufträgen gelernt hat. Kurz halten: lieber zehn klare Regeln als drei Seiten.

## Wie wir arbeiten
- Antworten und Texte auf Deutsch, in einfacher Sprache.
- Nichts veröffentlichen, hochladen, verschicken oder endgültig löschen ohne ausdrückliches OK.

## Vorlieben

## Gelernt aus Aufträgen
`;

module.exports = function setupWissen({ ipcMain, shell, dialog, getWin, dataDir, team }) {
  const dir = path.join(dataDir, 'agentur');
  const handbuchFile = path.join(dir, 'handbuch.md');
  const notesDir = path.join(dir, 'notizen');
  const jobsDir = path.join(dir, 'auftraege');
  const kundenDir = path.join(dir, 'kunden');
  const zuordnungFile = path.join(kundenDir, 'zuordnung.json');
  const tabsDir = path.join(dir, '.tabs');

  function ensure() {
    for (const d of [dir, notesDir, jobsDir, kundenDir, tabsDir]) fs.mkdirSync(d, { recursive: true });
    if (!fs.existsSync(handbuchFile)) fs.writeFileSync(handbuchFile, HANDBUCH);
  }
  ensure();
  // Tab-Kunden gelten nur, solange die App läuft: alte Dateien vom letzten Start weg.
  try {
    for (const n of fs.readdirSync(tabsDir)) if (/\.(json|gemeldet|tmp)$/.test(n)) fs.rmSync(path.join(tabsDir, n), { force: true });
  } catch { /* leer */ }

  const stat = (f) => { try { return fs.statSync(f); } catch { return null; } };
  const readText = (f) => { try { return fs.readFileSync(f, 'utf8'); } catch { return ''; } };

  // Welche Datei gehört zu (art, id)? Nur bekannte Arten und sichere Namen.
  function fileOf(kind, id) {
    if (kind === 'handbuch') return handbuchFile;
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
    return path.join(kundeDir(id), art);
  };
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
    ensure();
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
    ensure();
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
    return f;
  }

  function jobs() {
    let names = [];
    try { names = fs.readdirSync(jobsDir).filter((n) => JOB_RE.test(n) && !n.startsWith('.')); } catch { /* keine */ }
    return names.map((name) => {
      const file = path.join(jobsDir, name);
      const head = readText(file).slice(0, 4000);
      const title = head.match(/^#\s+(.+)$/m)?.[1].replace(/^Auftrag:\s*/i, '').trim() || name.replace(/\.md$/, '');
      const status = head.match(/^\*{0,2}Status:\*{0,2}\s*(.+)$/im)?.[1].replace(/\*+/g, '').trim() || '';
      return { name, title, status, mtime: stat(file)?.mtimeMs || 0 };
    }).sort((a, b) => b.mtime - a.mtime);
  }

  function list() {
    ensure();
    const agents = team.active().filter((a) => !a.id.startsWith('rat-'));
    return {
      dir,
      notes: agents.map((a) => {
        const s = stat(path.join(notesDir, `${a.id}.md`));
        return { id: a.id, label: a.label, size: s?.size || 0 };
      }),
      jobs: jobs(),
      kunden: kunden(),
    };
  }

  ipcMain.handle('wissen:list', () => list());

  ipcMain.handle('wissen:read', (_e, { kind, id }) => {
    const file = fileOf(kind, id);
    return { text: readText(file), mtime: stat(file)?.mtimeMs || 0 };
  });

  // Speichern nur, wenn die Datei seit dem Lesen nicht geändert wurde (z. B. von Claude).
  ipcMain.handle('wissen:write', (_e, { kind, id, text, mtime }) => {
    if (kind === 'auftrag') throw new Error('Auftragsmappen schreibt der Projektleiter.');
    const file = fileOf(kind, id);
    const now = stat(file)?.mtimeMs || 0;
    if (mtime != null && now && Math.abs(now - mtime) > 1) {
      return { ok: false, reason: 'changed' };
    }
    const body = String(text ?? '').slice(0, MAX_TEXT);
    ensure();
    writeAtomic(file, body.endsWith('\n') || !body ? body : body + '\n');
    return { ok: true, mtime: stat(file)?.mtimeMs || 0 };
  });

  ipcMain.handle('wissen:reveal', (_e, arg) => {
    ensure();
    let file = null;
    try { if (arg?.kind) file = fileOf(arg.kind, arg.id); } catch { /* Ordner zeigen */ }
    if (file && fs.existsSync(file)) shell.showItemInFolder(file);
    else shell.openPath(dir);
    return true;
  });

  // ---------- Kunden: IPC ----------
  ipcMain.handle('kunden:list', () => { ensure(); return kunden(); });
  ipcMain.handle('kunden:create', (_e, name) => createKunde(name));

  // Ganzer Kunde in den Papierkorb (nie endgültig löschen); Zuordnungen auf ihn fallen weg.
  ipcMain.handle('kunden:trash', async (_e, id) => {
    const d = kundeDir(id);
    await shell.trashItem(d);
    const z = readZuordnung();
    let changed = false;
    for (const [k, v] of Object.entries(z)) if (v === id) { delete z[k]; changed = true; }
    if (changed) writeZuordnung(z);
    return true;
  });

  ipcMain.handle('kunden:addFiles', (_e, { id, art, paths }) => addFiles(id, art, paths));
  ipcMain.handle('kunden:trashFile', async (_e, { id, art, name }) => { await shell.trashItem(fileIn(id, art, name)); return true; });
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
    ensure();
    writeAtomic(path.join(tabsDir, `${tab}.json`), JSON.stringify({ kunde }));
    return true;
  });

  return { dir };
};
