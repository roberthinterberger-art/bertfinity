// Bertfinity – Agentur-Wissen: Handbuch für alle, Notizen je Agent, Auftragsmappen.
// Alles liegt als Markdown im Datenordner unter agentur/. Der Hook hooks/wissen.mjs gibt
// Handbuch und Notizen jeder Claude-Sitzung und jedem Agenten beim Start mit; die Mappen
// legt der Skill „auftrag“ an. Die Oberfläche (renderer/wissen.js) zeigt und bearbeitet sie.
const fs = require('node:fs');
const path = require('node:path');

const ID_RE = /^[a-z][a-z0-9-]{0,40}$/;
const JOB_RE = /^[\w.,()äöüÄÖÜß-]{1,120}\.md$/;
const MAX_TEXT = 200_000;

const HANDBUCH = `# Agentur-Handbuch

Dieses Handbuch lesen der Projektleiter und alle Agenten von Bertfinity zu Beginn jeder Arbeit. Hier steht, was für alle gilt: wie gearbeitet wird, was gefällt und was nicht, und was das Team aus früheren Aufträgen gelernt hat. Kurz halten: lieber zehn klare Regeln als drei Seiten.

## Wie wir arbeiten
- Antworten und Texte auf Deutsch, in einfacher Sprache.
- Nichts veröffentlichen, hochladen, verschicken oder endgültig löschen ohne ausdrückliches OK.

## Vorlieben

## Gelernt aus Aufträgen
`;

module.exports = function setupWissen({ ipcMain, shell, dataDir, team }) {
  const dir = path.join(dataDir, 'agentur');
  const handbuchFile = path.join(dir, 'handbuch.md');
  const notesDir = path.join(dir, 'notizen');
  const jobsDir = path.join(dir, 'auftraege');

  function ensure() {
    for (const d of [dir, notesDir, jobsDir]) fs.mkdirSync(d, { recursive: true });
    if (!fs.existsSync(handbuchFile)) fs.writeFileSync(handbuchFile, HANDBUCH);
  }
  ensure();

  const stat = (f) => { try { return fs.statSync(f); } catch { return null; } };
  const readText = (f) => { try { return fs.readFileSync(f, 'utf8'); } catch { return ''; } };

  // Welche Datei gehört zu (art, id)? Nur bekannte Arten und sichere Namen.
  function fileOf(kind, id) {
    if (kind === 'handbuch') return handbuchFile;
    if (kind === 'notiz' && ID_RE.test(String(id))) return path.join(notesDir, `${id}.md`);
    if (kind === 'auftrag' && JOB_RE.test(String(id)) && !String(id).startsWith('.')) return path.join(jobsDir, id);
    throw new Error('Unbekannte Datei.');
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
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, body.endsWith('\n') || !body ? body : body + '\n');
    fs.renameSync(tmp, file);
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

  return { dir };
};
