// Bertfinity – Dateiliste: Vorschaubilder, Quick Look, Öffnen, Ordner beobachten.
// Alles nur für Dateien im Projektordner des anfragenden Tabs. Die Oberfläche meldet den
// Projektordner je Tab (files:watch); jeder Pfad wird hier per realpath geprüft, damit auch
// Verknüpfungen (Symlinks) aus dem Projekt heraus nicht durchrutschen.
// Vorschaubilder macht macOS (Quick Look) über nativeImage.createThumbnailFromPath. Die
// Oberfläche bekommt nur PNG-Daten (data:-Adresse), nie eine file://-Adresse und nie SVG-Text.
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');

const MAX_BYTES = 50 * 1024 * 1024;   // größere Dateien bekommen kein Vorschaubild
const SIZES = { list: { width: 40, height: 40 }, big: { width: 480, height: 320 } };
// Nur diese Arten bekommen ein Vorschaubild. Andere (z. B. HTML) könnte Quick Look mit
// Inhalten aus dem Netz zeichnen.
const THUMB_EXT = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg', 'heic', 'tif', 'tiff', 'pdf',
  'psd', 'ai', 'eps', 'indd', 'idml', 'afdesign', 'sketch', 'fig']);
// Doppelklick öffnet nur bekannte, harmlose Arten im Standardprogramm. Alles andere (Programme,
// Skripte, Terminal-Dateien, Verknüpfungen, HTML …) zeigt Bertfinity nur im Finder.
const TEXT_EXT = ['txt', 'md', 'rtf', 'csv', 'json'];
const MEDIA_EXT = ['mp4', 'mov', 'm4v', 'webm', 'mp3', 'wav', 'aif', 'aiff', 'm4a'];
// Keine alten Office-Formate (doc, xls, ppt: Makros). pages/numbers/key können Paket-Ordner sein (PKG_EXT).
const OFFICE_EXT = ['docx', 'xlsx', 'pptx', 'pages', 'numbers', 'key', 'odt'];
const PKG_EXT = new Set(['pages', 'numbers', 'key']);
const OPEN_EXT = new Set([...THUMB_EXT, ...TEXT_EXT, ...MEDIA_EXT, ...OFFICE_EXT].filter((e) => e !== 'svg')); // SVG: nur Quick Look
// Quick Look (Leertaste) nur für Bilder, PDFs, Gestaltungs-, Text- und Mediendateien.
const LOOK_EXT = new Set([...THUMB_EXT, ...TEXT_EXT, ...MEDIA_EXT]);
const QUEUE_MAX = 300;
const RUN_MAX = 3;
const CACHE_BYTES = 40 * 1024 * 1024;
const TAB = /^t\d{1,6}$/;
const ext = (p) => (path.extname(p).slice(1) || '').toLowerCase();

// Ereignisse, die niemand sehen will: versteckte Dateien und Ordner (.git, .bertfinity,
// .DS_Store …), node_modules, dist*, Zwischenstände von Programmen.
function ignored(rel) {
  const parts = rel.split(/[\\/]/);
  return parts.some((s) => !s || s.startsWith('.') || s === 'node_modules' || s === 'dist' || /^dist-/i.test(s))
    || /~$|\.(tmp|swp|crdownload|part)$/i.test(parts.at(-1));
}

// Liegt p (echt, nach realpath) in root (schon echt)? Gibt den echten Pfad zurück oder null.
function insideReal(root, p) {
  if (!root || typeof p !== 'string' || !p || p.length > 4096 || /[\0\r\n]/.test(p) || !path.isAbsolute(p)) return null;
  let real;
  try { real = fs.realpathSync.native(p); } catch { return null; }
  return real === root || real.startsWith(root + path.sep) ? real : null;
}

// Kann eine SVG-Datei Inhalte nachladen, zeichnet Bertfinity kein Vorschaubild. Grobe zweite
// Absicherung neben der Sperre von macOS: lieber zu oft „nein“ (dann steht ein Symbol da).
// Verdächtig: Adressen mit Schema oder //, Entities und DTDs (verstecken Adressen), srcset, data=,
// eingebettete Objekte und HTML, Backslash-Escapes in CSS, @import.
function svgLoadsNet(file) {
  try {
    const buf = fs.readFileSync(file);
    // UTF-16 (BOM FF FE / FE FF) oder NUL-Bytes: nicht zuverlässig prüfbar, also kein Vorschaubild.
    if ((buf[0] === 0xff && buf[1] === 0xfe) || (buf[0] === 0xfe && buf[1] === 0xff) || buf.includes(0)) return true;
    const txt = buf.toString('utf8')
      .replace(/xmlns(:[\w-]+)?\s*=\s*(["'])[^"']*\2/gi, '')
      // Standard-Zeile aus Illustrator & Co. (ohne eigene Einträge), sonst bekäme kaum ein Export ein Bild
      .replace(/<!DOCTYPE\s+svg\s+PUBLIC\s+"-\/\/W3C\/\/DTD SVG 1\.[01]( Basic| Tiny)?\/\/EN"\s+"http:\/\/www\.w3\.org\/Graphics\/SVG\/1\.[01]\/DTD\/svg1[01](-basic|-tiny)?\.dtd"\s*>/i, '');
    const far = '(?:[a-z][a-z0-9+.-]*:(?!#)|//)'; // jede Adresse mit Schema oder //, außer data:
    return new RegExp(`(?:href|src)\\s*=\\s*["']?\\s*(?!data:)${far}`, 'i').test(txt)
      || new RegExp(`url\\(\\s*["']?\\s*(?!data:)${far}`, 'i').test(txt)
      // jede Zeichenkette in Anführungszeichen oder Klammer, die mit schema:// oder // beginnt
      // (nicht bloß „wort:“, sonst fiele jedes style="fill:…" heraus)
      || /["'(]\s*(?!data:)(?:[a-z][a-z0-9+.-]*:\s*\/\/|\/\/)/i.test(txt)
      || /&#|<!ENTITY|<!DOCTYPE[^>]*\[|@import|image-set|srcset|\bdata\s*=|<\s*(object|iframe|embed|foreignObject|script|link)\b|\\[0-9a-f]/i.test(txt);
  } catch { return true; }
}

module.exports = function dateien({ ipcMain, shell, dialog, nativeImage, getWin, send, tabCwd }) {
  const roots = new Map(); // tab -> { root, shown, watcher, timer, pending:Set, many, since }

  // ---------- Projekt je Tab ----------
  function stop(tab) {
    const r = roots.get(tab);
    if (!r) return;
    clearTimeout(r.timer);
    try { r.watcher?.close(); } catch { /* schon zu */ }
    roots.delete(tab);
  }

  function flush(tab) {
    const r = roots.get(tab);
    if (!r) return;
    r.timer = null;
    const rels = [...r.pending];
    r.pending.clear();
    if (r.many) { r.many = false; send('files:changed', { tab, many: true }); return; }
    const changes = [];
    for (const rel of rels) {
      const abs = path.join(r.shown, rel);
      let st = null;
      try { st = fs.lstatSync(path.join(r.root, rel)); } catch { /* weg */ }
      if (!st) changes.push({ path: abs, kind: 'gone' });
      else if (st.isDirectory()) changes.push({ path: abs, kind: 'dir' });
      else if (st.isFile()) changes.push({ path: abs, kind: 'file', born: st.birthtimeMs >= r.since - 1000 });
    }
    if (changes.length) send('files:changed', { tab, changes });
  }

  function watch(tab, dir) {
    stop(tab);
    if (typeof tab !== 'string' || !TAB.test(tab) || typeof dir !== 'string' || !path.isAbsolute(dir)) return false;
    let root;
    try {
      root = fs.realpathSync.native(dir);
      if (!fs.statSync(root).isDirectory()) return false;
    } catch { return false; }
    // Nur den Ordner, in dem main die Shell dieses Tabs gestartet hat (oder einen, der ihn enthält).
    let cwd = null;
    try { cwd = fs.realpathSync.native(tabCwd(tab) || ''); } catch { return false; }
    if (cwd !== root && !cwd.startsWith(root + path.sep)) return false;
    // Benutzerordner, darüber oder /: nur, wenn die Shell genau dort läuft.
    const home = os.homedir();
    const wide = root === path.sep || root === home || home.startsWith(root + path.sep);
    if (wide && cwd !== root) return false;
    const r = { root, shown: path.resolve(dir), watcher: null, timer: null, pending: new Set(), many: false, since: Date.now() };
    roots.set(tab, r);
    // Benutzerordner oder ganze Festplatte nicht beobachten: viel zu viel Betrieb.
    if (wide) return true;
    try {
      r.watcher = fs.watch(root, { recursive: true, persistent: false }, (_ev, name) => {
        if (roots.get(tab) !== r) return;
        if (name == null) r.many = true;
        else {
          const rel = String(name);
          if (ignored(rel)) return;
          if (r.pending.size >= 2000) r.many = true; else r.pending.add(rel);
        }
        if (!r.timer) r.timer = setTimeout(() => flush(tab), 300);
      });
      // Ordner gelöscht, Laufwerk weg …: still aufhören, nie abstürzen.
      r.watcher.on('error', () => { try { r.watcher.close(); } catch {} r.watcher = null; });
    } catch { r.watcher = null; }
    return true;
  }

  // Prüft Tab und Pfad. Gibt den echten Pfad zurück oder null.
  function check(tab, p) {
    if (typeof tab !== 'string' || !TAB.test(tab)) return null;
    return insideReal(roots.get(tab)?.root, p);
  }

  // ---------- Vorschaubilder ----------
  const cache = new Map(); // key -> data-URL ('' = gibt keins), älteste zuerst
  let cacheBytes = 0;
  function remember(key, url) {
    cache.set(key, url);
    cacheBytes += url.length;
    for (const [k, v] of cache) {
      if (cacheBytes <= CACHE_BYTES) break;
      cache.delete(k);
      cacheBytes -= v.length;
    }
  }
  const queue = [];
  let running = 0;
  function pump() {
    while (running < RUN_MAX && queue.length) {
      const job = queue.shift();
      running++;
      make(job.real, job.size).then(job.done, () => job.done(RETRY)).finally(() => { running--; pump(); });
    }
  }
  // Ergebnis: { url } | { none: true } (gibt keins) | { retry: true } (später noch einmal fragen)
  const NONE = { none: true };
  const RETRY = { retry: true };
  async function make(real, size) {
    let st;
    try { st = fs.statSync(real); } catch { return RETRY; }
    if (!st.isFile() || st.size > MAX_BYTES) return NONE;
    if (st.size === 0) return RETRY; // wird vielleicht gerade geschrieben
    const key = `${size}|${real}|${st.mtimeMs}|${st.size}`;
    if (cache.has(key)) {
      const v = cache.get(key);
      cache.delete(key); cache.set(key, v); // nach hinten: zuletzt benutzt
      return v ? { url: v } : NONE;
    }
    if (ext(real) === 'svg' && svgLoadsNet(real)) { remember(key, ''); return NONE; }
    let url = '';
    try {
      const img = await nativeImage.createThumbnailFromPath(real, SIZES[size]);
      if (img && !img.isEmpty()) url = img.toDataURL(); // PNG
    } catch { url = ''; }
    remember(key, url);
    return url ? { url } : NONE;
  }

  ipcMain.handle('files:watch', (_e, { tab, dir } = {}) => watch(tab, dir));
  ipcMain.handle('files:unwatch', (_e, tab) => { stop(tab); return true; });

  ipcMain.handle('files:thumb', (_e, { tab, file, size } = {}) => {
    if (!Object.hasOwn(SIZES, size) || typeof file !== 'string' || !THUMB_EXT.has(ext(file))) return NONE;
    if (!roots.has(tab)) return RETRY; // Projekt des Tabs noch nicht angemeldet
    const real = check(tab, file);
    if (!real || !THUMB_EXT.has(ext(real))) return NONE;
    return new Promise((done) => {
      if (queue.length >= QUEUE_MAX) queue.shift().done(RETRY); // Älteste fallen weg (schnell gescrollt)
      queue.push({ real, size, done });
      pump();
    });
  });

  // Quick Look (macOS-Vorschau), wie Leertaste im Finder.
  ipcMain.handle('files:quickLook', (_e, { tab, file } = {}) => {
    const real = check(tab, file);
    const win = getWin();
    if (!real || !win || win.isDestroyed()) return false;
    try { if (!fs.statSync(real).isFile()) return false; } catch { return false; }
    if (!LOOK_EXT.has(ext(real))) { shell.showItemInFolder(real); return 'finder'; }
    win.previewFile(real, path.basename(real)); // geprüfter echter Pfad
    return true;
  });
  ipcMain.handle('files:closeQuickLook', () => { try { getWin()?.closeFilePreview(); } catch {} return true; });

  // Doppelklick: im Standardprogramm öffnen (nur OPEN_EXT, nie ausführbar), sonst im Finder zeigen.
  ipcMain.handle('files:open', async (_e, { tab, file } = {}) => {
    const real = check(tab, file);
    if (!real) return { ok: false, reason: 'outside' };
    let st;
    try { st = fs.statSync(real); } catch { return { ok: false, reason: 'missing' }; }
    const pkg = st.isDirectory() && PKG_EXT.has(ext(real)); // Pages/Numbers/Keynote als Paket-Ordner
    if (!st.isFile() && !pkg) return { ok: false, reason: 'missing' };
    if (!OPEN_EXT.has(ext(real)) || (!pkg && (st.mode & 0o111))) {
      shell.showItemInFolder(real);
      return { ok: false, reason: 'finder' };
    }
    const err = await shell.openPath(real);
    return err ? { ok: false, reason: 'failed' } : { ok: true };
  });

  // Ziele-Graph (Skill ziele): <Projekt>/.bertfinity/ziele.json des Tabs als Text. Die Oberfläche
  // prüft und zeichnet ihn (ziele.js). Nur eine echte Datei im Projektordner, keine Verknüpfung nach
  // draußen, höchstens ZIELE_MAX Bytes. Mit mtime, damit die Oberfläche nur bei Änderung neu zeichnet.
  const ZIELE_MAX = 2 * 1024 * 1024;
  const zieleFile = (root) => {
    const file = path.join(root, '.bertfinity', 'ziele.json');
    // Keine Verknüpfungen, weder Ordner noch Datei (wie der Hook wissen.mjs).
    try { if (fs.lstatSync(path.dirname(file)).isSymbolicLink() || fs.lstatSync(file).isSymbolicLink()) return null; } catch { return null; }
    return insideReal(root, file);
  };
  ipcMain.handle('ziele:read', (_e, { tab, mtime } = {}) => {
    if (typeof tab !== 'string' || !TAB.test(tab)) return { none: true };
    const r = roots.get(tab);
    if (!r) return { retry: true };
    const real = zieleFile(r.root);
    if (!real) return { none: true };
    try {
      const st = fs.statSync(real);
      if (!st.isFile()) return { none: true };
      if (st.size > ZIELE_MAX) return { error: 'gross' };
      if (mtime === st.mtimeMs) return { same: true };
      return { text: fs.readFileSync(real, 'utf8'), mtime: st.mtimeMs, project: path.basename(r.shown) };
    } catch { return { none: true }; }
  });

  // Ein Ziel entfernen (Knopf im Ziele-Graphen). Nur dieses Ziel und seine Nennung in „braucht“; alles
  // andere in der Datei bleibt. Immer mit Rückfrage hier in main, Stand davor in ziele-vorher.json.
  const ZIEL_ID = /^[a-z0-9][a-z0-9-]{0,79}$/;
  const zieleUndo = new Map(); // Tab -> { real, text, mtime } des letzten Entfernens
  // Erst daneben schreiben, dann umbenennen: nie eine halbe Datei, und folgt keiner Verknüpfung.
  const schreibe = (file, text, mode) => {
    const tmp = `${file}.${process.pid}-${Date.now()}.tmp`;
    try {
      fs.writeFileSync(tmp, text, { flag: 'wx' });
      if (mode != null) fs.chmodSync(tmp, mode & 0o777); // Rechte behalten (geteilte Projektordner)
      fs.renameSync(tmp, file);
    } catch (e) { fs.rmSync(tmp, { force: true }); throw e; }
  };
  ipcMain.handle('ziele:remove', async (_e, { tab, id, mtime } = {}) => {
    if (typeof tab !== 'string' || !TAB.test(tab) || typeof id !== 'string' || !ZIEL_ID.test(id)) return { ok: false };
    const root = roots.get(tab)?.root;
    const real = root && zieleFile(root);
    if (!real) return { ok: false };
    try {
      const st = fs.statSync(real);
      if (!st.isFile() || st.size > ZIELE_MAX) return { ok: false };
      if (st.mtimeMs !== mtime) return { ok: false, changed: true };
      const text = fs.readFileSync(real, 'utf8');
      const daten = JSON.parse(text);
      if (!Array.isArray(daten?.ziele)) return { ok: false };
      const ziel = daten.ziele.find((z) => z?.id === id);
      const gleiche = daten.ziele.filter((z) => z?.id === id).length;
      if (!ziel) return { ok: false, changed: true };
      const titel = (typeof ziel.titel === 'string' ? ziel.titel.replace(/[\u0000-\u001f\u007f-\u009f\u200e\u200f\u2028-\u202e\u2066-\u2069]/g, ' ').trim().slice(0, 120) : '') || id;
      const warten = daten.ziele.filter((z) => z?.id !== id && Array.isArray(z?.braucht) && z.braucht.includes(id)).length;
      const { response } = await dialog.showMessageBox(getWin(), {
        type: 'question',
        message: `Ziel „${titel}“ entfernen?`,
        detail: `${gleiche > 1 ? `Die Kennung „${id}“ kommt ${gleiche}-mal vor, alle ${gleiche} Einträge werden entfernt.\n\n` : ''}${warten ? `${warten === 1 ? 'Ein anderes Ziel wartet' : `${warten} andere Ziele warten`} darauf und ${warten === 1 ? 'braucht' : 'brauchen'} es dann nicht mehr.\n\n` : ''}Nur das Ziel verschwindet aus dem Graphen. Dateien und Auftragsmappen bleiben.`,
        buttons: ['Ziel entfernen', 'Abbrechen'], defaultId: 1, cancelId: 1,
      });
      if (response !== 0) return { ok: false, cancelled: true };
      // Während der Rückfrage kann sich alles geändert haben.
      if (roots.get(tab)?.root !== root || zieleFile(root) !== real || fs.statSync(real).mtimeMs !== mtime) return { ok: false, changed: true };
      daten.ziele = daten.ziele.filter((z) => z?.id !== id);
      for (const z of daten.ziele) if (Array.isArray(z?.braucht)) z.braucht = z.braucht.filter((b) => b !== id);
      schreibe(path.join(path.dirname(real), 'ziele-vorher.json'), text, st.mode);
      schreibe(real, `${JSON.stringify(daten, null, 2)}\n`, st.mode);
      zieleUndo.set(tab, { real, text, mtime: fs.statSync(real).mtimeMs });
      return { ok: true };
    } catch { return { ok: false }; }
  });
  ipcMain.handle('ziele:undo', (_e, { tab } = {}) => {
    const u = typeof tab === 'string' ? zieleUndo.get(tab) : null;
    const root = u && roots.get(tab)?.root;
    if (!root) return { ok: false };
    try {
      if (zieleFile(root) !== u.real || fs.statSync(u.real).mtimeMs !== u.mtime) return { ok: false, changed: true };
      schreibe(u.real, u.text, fs.statSync(u.real).mode);
      zieleUndo.delete(tab);
      return { ok: true };
    } catch { return { ok: false }; }
  });

  return { stopAll: () => { for (const tab of [...roots.keys()]) stop(tab); } };
};

module.exports.ignored = ignored;
module.exports.insideReal = insideReal;
module.exports.svgLoadsNet = svgLoadsNet;
