// Bertfinity – Agenten verwalten: eingebaute ausblenden, eigene anlegen/bearbeiten/löschen.
// Eigene Agenten liegen als agents/*.md in einem zweiten Plugin ("mein-team") im
// Datenordner. Die .md-Dateien sind die Quelle: wer eine Datei dort hineinlegt
// (oder importiert), hat den Agenten. Daraus wird auch der Rat-Skill "Mein Team" erzeugt.
//
// Eigene Agenten teilen (freiwillig, Haken „Eigene Agenten“ bei „Gemeinsam nutzen“, siehe wissen.js):
// Quelle ist dann <gemeinsamer Ordner>/agenten/*.md. Claude lädt weiter team-plugin/agents/ (fester
// Pfad, auch für offene Tabs und geplante Aufgaben); dorthin kommt eine geprüfte Kopie (mirror(),
// nur bekannte Felder, so wie agentMd sie schreibt). Die bisherigen eigenen Agenten dieses Macs
// liegen solange in agenten-vor-dem-teilen/ und kommen beim Abschalten zurück (reconcile()).
// Ist der Ordner nicht erreichbar, bleibt die letzte Kopie in Gebrauch, Ändern ist dann gesperrt.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const TEAM_PLUGIN = 'mein-team';
// Die eingebauten Agenten aus dem Bertfinity-Plugin (ihr Aussehen steht in renderer/agents.js).
const BUILTIN = [
  { id: 'design', label: 'Design', description: 'Gestaltung: UI, Layout, Farben, Typografie, Logos, Bildbearbeitung, 3D (Blender)' },
  { id: 'code', label: 'Code', description: 'Programmieren, Fehler beheben, Architektur' },
  { id: 'seo', label: 'SEO/GEO', description: 'Suchmaschinen-Optimierung mit den claude-seo-Skills' },
  { id: 'redaktion', label: 'Redaktion', description: 'Texte, Blog, Social Media, Tonalität' },
  { id: 'research', label: 'Research', description: 'Recherche im Web und im Projekt' },
  { id: 'qa', label: 'QA', description: 'Tests, Review, kaputte Links, Qualität' },
  { id: 'video', label: 'Video', description: 'Schnitt, Komposition, Motion Design, Premiere Pro und After Effects' },
];
const RESERVED = new Set(['claude', ...BUILTIN.map((a) => a.id)]);
const ID_RE = /^[a-z][a-z0-9-]{0,30}$/;
// Claude Code kennt nur die ersten acht Farben (Feld color). Bertfinity hat mehr; die stehen
// in bf-color, und color bekommt die nächstliegende Claude-Farbe (oder fehlt).
const CC_COLORS = ['red', 'blue', 'green', 'yellow', 'purple', 'orange', 'pink', 'cyan'];
const EXTRA_COLORS = { indigo: 'blue', lime: 'green', brown: 'orange', teal: 'cyan', magenta: 'pink', navy: 'blue', silver: '', graphite: '' };
const COLORS = [...CC_COLORS, ...Object.keys(EXTRA_COLORS)];
const MODELS = ['sonnet', 'opus', 'haiku'];
const TOOL_PRESETS = {
  read: 'Read, Glob, Grep, WebSearch, WebFetch, Skill',
  write: 'Read, Write, Edit, Glob, Grep, Bash, WebSearch, WebFetch, Skill',
};

module.exports = setupAgents;
function setupAgents({ ipcMain, dialog, shell, getWin, dataDir }) {
  const teamDir = path.join(dataDir, 'team-plugin');
  const agentsDir = path.join(teamDir, 'agents');
  const settingsFile = path.join(dataDir, 'agents.json');
  const backupDir = path.join(dataDir, 'agenten-vor-dem-teilen');
  const listeners = [];
  const deletedIds = new Set(); // selbst gelöscht (tasks.js räumt deren Aufgaben weg), siehe takeDeleted
  // Geteilt? { dir: <gemeinsamer Ordner>/agenten, ort, why: () => Grund für nur lesen oder '' } – setzt wissen.js.
  let geteilt = null;
  const MAX_SHARED = 200; // Dateien
  const MAX_SHARED_SIZE = 256 * 1024; // je Datei

  function loadSettings() {
    try {
      const s = JSON.parse(fs.readFileSync(settingsFile, 'utf8'));
      return { hidden: Array.isArray(s.hidden) ? s.hidden.filter((id) => RESERVED.has(id)) : [] };
    } catch { return { hidden: [] }; }
  }

  // ---------- .md lesen und schreiben ----------
  function parseAgent(file) {
    let txt;
    try { txt = fs.readFileSync(file, 'utf8'); } catch { return null; }
    const m = txt.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
    if (!m) return null;
    const fm = {};
    let last = '';
    for (const line of m[1].split(/\r?\n/)) {
      // YAML-Liste über mehrere Zeilen („tools:“ und darunter „  - Read“): zu „Read, Grep“ zusammenfassen.
      const item = line.match(/^\s+-\s+(.+)$/);
      if (item && last) { fm[last] = [fm[last], item[1].trim().replace(/^["']|["']$/g, '')].filter(Boolean).join(', '); continue; }
      const kv = line.match(/^([a-zA-Z-]+):\s*(.*)$/);
      if (!kv) { last = ''; continue; }
      last = kv[1];
      let v = kv[2].trim();
      if (v.startsWith('"')) { try { v = JSON.parse(v); } catch { v = v.slice(1, -1); } } else v = v.replace(/^'|'$/g, '');
      // Steuerzeichen raus: Ein „\n“ in Anführungszeichen würde sonst beim Neuschreiben
      // der Kopfzeilen eigene Felder einschleusen (z. B. aus dem geteilten Ordner).
      fm[kv[1]] = String(v).replace(/[\x00-\x1f\x7f-\x9f\u2028\u2029]+/g, ' ').trim();
    }
    const id = fm.name;
    if (!id || !ID_RE.test(id) || RESERVED.has(id)) return null;
    return {
      id,
      label: (fm.label || id.replace(/^\w/, (c) => c.toUpperCase())).slice(0, 40),
      description: fm.description || '',
      // Stand „tools:“ da, ergab aber nichts Lesbares: nur lesen statt „alle Werkzeuge“.
      tools: cleanTools(fm.tools) || ('tools' in fm ? 'Read, Glob, Grep' : ''),
      color: COLORS.includes(fm['bf-color']) ? fm['bf-color'] : CC_COLORS.includes(fm.color) ? fm.color : '',
      model: MODELS.includes(fm.model) ? fm.model : '',
      instructions: m[2].trim(),
    };
  }

  const oneLine = (s) => String(s).replace(/[\x00-\x1f\x7f-\x9f\u2028\u2029]+/g, ' ').trim();
  // Werkzeug-Liste als eine Zeile. Nie leer machen, was nicht leer war: Leer heißt für Claude Code
  // „alle Werkzeuge“. agentMd schreibt sie in Anführungszeichen, damit sie nie ein neues Feld wird.
  function cleanTools(t) {
    t = oneLine(t || '');
    const list = t.match(/^\[(.*)\]$/); // YAML-Liste [Read, Grep]
    if (list) t = list[1].split(',').map((x) => x.trim().replace(/^["']|["']$/g, '')).filter(Boolean).join(', ');
    return t;
  }
  const q = (s) => JSON.stringify(oneLine(s));
  function agentMd(a) {
    return [
      '---',
      `name: ${a.id}`,
      `label: ${q(a.label)}`,
      `description: ${q(a.description)}`,
      ...(cleanTools(a.tools) ? [`tools: ${q(cleanTools(a.tools))}`] : []),
      ...(CC_COLORS.includes(a.color) ? [`color: ${a.color}`] : []),
      ...(EXTRA_COLORS[a.color] ? [`color: ${EXTRA_COLORS[a.color]}`] : []),
      ...(Object.hasOwn(EXTRA_COLORS, a.color) ? [`bf-color: ${a.color}`] : []),
      ...(a.model ? [`model: ${a.model}`] : []),
      '---',
      '',
      a.instructions.trim(),
      '',
    ].join('\n');
  }

  // Eigene Agenten, deren Kurzname später für einen eingebauten Agenten reserviert wurde
  // (z. B. ein eigener „Video“ vor 0.2.10), bekommen einen freien Kurznamen, statt zu verschwinden.
  function migrateReserved() {
    let files = [];
    try { files = fs.readdirSync(agentsDir).filter((f) => f.endsWith('.md')); } catch { return; }
    const ids = new Set(files.map((f) => f.slice(0, -3)));
    for (const f of files) {
      const file = path.join(agentsDir, f);
      let txt;
      try { txt = fs.readFileSync(file, 'utf8'); } catch { continue; }
      const fm = txt.match(/^---\r?\n([\s\S]*?)\r?\n---/);
      const name = fm?.[1].match(/^name:\s*(\S+)\s*$/m)?.[1];
      if (!name || !RESERVED.has(name) || name === 'claude') continue;
      let id = `${name}-team`.slice(0, 31);
      for (let n = 2, base = id; ids.has(id); n++) id = `${base.slice(0, 28)}-${n}`;
      const builtin = BUILTIN.find((a) => a.id === name);
      let head = fm[1].replace(/^name:.*$/m, `name: ${id}`);
      const label = head.match(/^label:\s*(.*)$/m)?.[1];
      const plain = label ? label.replace(/^"|"$/g, '') : name.replace(/^\w/, (c) => c.toUpperCase());
      const fixed = plain.toLowerCase() === builtin.label.toLowerCase() ? `${plain} (eigener)` : plain;
      head = label ? head.replace(/^label:.*$/m, `label: ${JSON.stringify(fixed)}`) : head.replace(/^name:.*$/m, `$&\nlabel: ${JSON.stringify(fixed)}`);
      try {
        fs.writeFileSync(path.join(agentsDir, `${id}.md`), txt.replace(fm[1], () => head));
        if (`${id}.md` !== f) fs.rmSync(file);
        ids.add(id);
        console.log(`Eigener Agent „${name}“ heißt jetzt „${id}“ (Kurzname ist jetzt eingebaut).`);
      } catch (e) { console.warn('Agent umbenennen fehlgeschlagen:', e.message); }
    }
  }

  // Liest alle gültigen Agenten eines Ordners (gleicher Kurzname zweimal: der erste gilt).
  function readAgents(d, max = Infinity) {
    let files = [];
    try { files = fs.readdirSync(d).filter((f) => f.endsWith('.md') && !f.startsWith('.')).sort().slice(0, max); } catch { /* noch keiner */ }
    const seen = new Set();
    const out = [];
    for (const f of files) {
      const file = path.join(d, f);
      try { const st = fs.statSync(file); if (!st.isFile() || st.size > MAX_SHARED_SIZE) continue; } catch { continue; }
      const a = parseAgent(file);
      if (!a || seen.has(a.id)) continue;
      seen.add(a.id);
      a.file = file;
      out.push(a);
    }
    return out;
  }

  // Ist der geteilte Agenten-Ordner da? Fehlt er (Cloud noch nicht geladen), nichts wegräumen.
  const sharedReady = () => { try { return !!geteilt && fs.statSync(geteilt.dir).isDirectory(); } catch { return false; } };

  function customAgents() {
    const live = sharedReady();
    if (!geteilt) migrateReserved();
    const list = live ? readAgents(geteilt.dir, MAX_SHARED) : readAgents(agentsDir);
    return list.sort((x, y) => x.label.localeCompare(y.label, 'de'));
  }

  // Geteilte Agenten als geprüfte Kopie dorthin, wo Claude sie lädt. true = etwas hat sich geändert.
  function mirror() {
    if (!sharedReady()) return false;
    const list = readAgents(geteilt.dir, MAX_SHARED);
    let changedAny = false;
    fs.mkdirSync(agentsDir, { recursive: true });
    const want = new Set();
    for (const a of list) {
      const name = `${a.id}.md`;
      want.add(name);
      const file = path.join(agentsDir, name);
      const body = agentMd(a);
      try { if (fs.readFileSync(file, 'utf8') === body) continue; } catch { /* neu */ }
      fs.writeFileSync(file, body);
      changedAny = true;
    }
    for (const f of fs.readdirSync(agentsDir)) {
      if (f.endsWith('.md') && !want.has(f)) { fs.rmSync(path.join(agentsDir, f), { force: true }); changedAny = true; }
    }
    return changedAny;
  }

  // Eigene Agenten dieses Macs beiseitelegen (Teilen an) oder zurückholen (Teilen aus). Nie löschen:
  // Was im Ordner zurück schon liegt, sind Kopien aus dem geteilten Ordner, die gibt es dort weiter.
  function reconcile() {
    const md = (d) => { try { return fs.readdirSync(d).filter((f) => f.endsWith('.md')); } catch { return []; } };
    if (geteilt && !fs.existsSync(backupDir)) {
      fs.mkdirSync(backupDir, { recursive: true });
      for (const f of md(agentsDir)) fs.renameSync(path.join(agentsDir, f), path.join(backupDir, f));
    } else if (!geteilt && fs.existsSync(backupDir)) {
      fs.mkdirSync(agentsDir, { recursive: true });
      for (const f of md(agentsDir)) fs.rmSync(path.join(agentsDir, f), { force: true });
      for (const f of md(backupDir)) fs.renameSync(path.join(backupDir, f), path.join(agentsDir, f));
      fs.rmSync(backupDir, { recursive: true, force: true });
    }
  }

  // Ändern erlaubt? Geteilt nur, wenn der Ordner erreichbar und beschreibbar ist und nicht „nur lesen“.
  function mustWriteAgents() {
    if (!geteilt) return;
    const why = geteilt.why() || (sharedReady() ? '' : 'Der gemeinsame Ordner ist gerade nicht erreichbar.');
    if (why) throw new Error(`${why} Eigene Agenten lassen sich deshalb hier nicht ändern.`);
  }
  const targetDir = () => (geteilt ? geteilt.dir : agentsDir);

  function seoInstalled() {
    const home = os.homedir();
    let enabled = {};
    try { enabled = JSON.parse(fs.readFileSync(path.join(home, '.claude', 'settings.json'), 'utf8')).enabledPlugins || {}; } catch { /* keine */ }
    try {
      const reg = JSON.parse(fs.readFileSync(path.join(home, '.claude', 'plugins', 'installed_plugins.json'), 'utf8'));
      return Object.keys(reg.plugins || {}).some((k) => k.split('@')[0] === 'claude-seo' && enabled[k] !== false);
    } catch { return false; }
  }

  // Alles, was Oberfläche, Aufgaben und Läufer brauchen.
  function state() {
    const { hidden } = loadSettings();
    const builtin = BUILTIN.map((a) => ({ ...a, type: `bertfinity:${a.id}`, builtin: true, hidden: hidden.includes(a.id) }));
    const custom = customAgents().map((a) => ({ ...a, type: `${TEAM_PLUGIN}:${a.id}`, builtin: false, hidden: false }));
    const gesperrt = geteilt ? (geteilt.why() || (sharedReady() ? '' : 'Der gemeinsame Ordner ist gerade nicht erreichbar.')) : '';
    return { builtin, custom, seoInstalled: seoInstalled(), teamDir, geteilt: geteilt ? { ort: geteilt.ort, ordner: geteilt.dir, gesperrt } : null };
  }
  const all = () => { const s = state(); return [...s.builtin, ...s.custom]; };
  const active = () => all().filter((a) => !a.hidden);

  // ---------- Plugin "mein-team" erzeugen ----------
  function writeIfChanged(file, content) {
    try { if (fs.readFileSync(file, 'utf8') === content) return; } catch { /* neu */ }
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
  }

  function ratSkill(list) {
    const names = list.map((a) => `\`${a.type}\``).join(', ');
    const lines = list.map((a) => `**${oneLine(a.label)}:** <1–2 Sätze>`).join('\n');
    return `---
name: rat
description: ${q(`Der Rat (Mein Team) – befragt alle Agenten des Bertfinity-Teams (${list.map((a) => a.label).join(', ')}) parallel zu einer Frage und fasst ihre Sichtweisen zu einer Empfehlung zusammen. Use when the user asks the council / "Rat fragen" in team mode.`)}
argument-hint: "<Frage>"
---

# Der Rat – Mein Team

<!-- Von Bertfinity erzeugt. Änderungen hier werden überschrieben; Agenten verwaltest du in Bertfinity. -->

Frage: $ARGUMENTS

Wenn keine Frage angegeben ist, nimm die letzte offene Frage aus dem Gespräch. Ist sie unklar, stelle genau eine Rückfrage, bevor du den Rat einberufst.

## Ablauf

1. **Frage schärfen:** Formuliere in einem Satz, was entschieden oder beantwortet werden soll, und sammle nur den nötigen Kontext (relevante Dateien, Ziele, Rahmenbedingungen). Knapp halten.

2. **Alle ${list.length} Agenten gleichzeitig befragen.** Starte in EINER Nachricht ${list.length} Agent-Aufrufe parallel:
   ${names}.
   Jeder bekommt die geschärfte Frage, den knappen Kontext und diesen Auftrag:

   > Du sitzt im Rat des Bertfinity-Teams. Beurteile die Frage ausschließlich aus Sicht deines Fachgebiets. Ändere keine Dateien. Antworte mit: 1. Einschätzung (1–2 Sätze), 2. Wichtigste Punkte aus deiner Sicht (max. 3), 3. Größtes Risiko, 4. Konkrete Empfehlung. Unter 250 Wörtern. Ist die Frage für dein Fachgebiet nicht relevant, sag das in einem Satz.

3. **Zusammenführen.** Unterschlage keinen Widerspruch. Wenn Fachgebiete sich widersprechen, benenne den Zielkonflikt und entscheide begründet.

## Ausgabe

\`\`\`
## Rat: <kurzer Titel>

${lines}

### Ergebnis
- **Einig:** …
- **Größter Widerspruch:** …
- **Empfehlung:** …
- **Nächste Schritte:** 1. … 2. … 3. …
\`\`\`

Kurz und auf einem Bildschirm lesbar halten. Antworte auf Deutsch.
`;
  }

  function sync() {
    fs.mkdirSync(agentsDir, { recursive: true });
    try { if (geteilt) mirror(); } catch (e) { console.warn('Geteilte Agenten kopieren:', e.message); }
    writeIfChanged(path.join(teamDir, '.claude-plugin', 'plugin.json'), JSON.stringify({
      name: TEAM_PLUGIN,
      version: '1.0.0',
      description: 'Eigene Agenten und Rat „Mein Team“ aus Bertfinity. Von Bertfinity verwaltet.',
      author: { name: 'Bertfinity' },
    }, null, 2) + '\n');
    writeIfChanged(path.join(teamDir, 'skills', 'rat', 'SKILL.md'), ratSkill(active()));
  }

  function changed() {
    sync();
    // Listener dürfen async sein: auch abgelehnte Promises abfangen.
    for (const fn of listeners) { try { Promise.resolve(fn()).catch((e) => console.error(e)); } catch (e) { console.error(e); } }
    return state();
  }

  // ---------- Prüfen, was aus der Oberfläche kommt ----------
  const slug = (s) => String(s).toLowerCase()
    .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').replace(/^[^a-z]+/, '').slice(0, 30).replace(/-+$/, '');

  function cleanInput(input, existing) {
    const label = String(input.label || '').trim().slice(0, 40);
    const description = String(input.description || '').replace(/\s+/g, ' ').trim().slice(0, 500);
    const instructions = String(input.instructions || '').trim().slice(0, 20000);
    if (!label) throw new Error('Bitte einen Namen angeben.');
    const clash = [...BUILTIN, ...customAgents()].find((a) => a.id !== existing?.id && a.label.toLowerCase() === label.toLowerCase());
    if (clash) throw new Error(`Einen Agenten „${clash.label}“ gibt es schon – bitte einen anderen Namen wählen.`);
    if (!description) throw new Error('Bitte beschreiben, wofür der Agent da ist – danach entscheidet Claude, wann es ihn einsetzt.');
    if (!instructions) throw new Error('Bitte Anweisungen angeben: Wie soll der Agent arbeiten?');
    let tools = String(input.tools ?? '');
    if (tools in TOOL_PRESETS) tools = TOOL_PRESETS[tools];
    else if (tools === 'all') tools = '';
    else tools = cleanTools(tools);
    let id = existing?.id;
    if (!id) {
      id = slug(label);
      if (!id) throw new Error('Der Name muss mindestens einen Buchstaben enthalten.');
      if (RESERVED.has(id) || id.startsWith('rat')) id = `${id}-team`.slice(0, 31);
      const taken = new Set(customAgents().map((a) => a.id));
      for (let n = 2, base = id; taken.has(id); n++) id = `${base.slice(0, 28)}-${n}`;
      if (!ID_RE.test(id)) throw new Error('Aus diesem Namen lässt sich kein gültiger Kurzname bilden.');
    }
    return {
      id, label, description, instructions, tools: tools.trim(),
      color: COLORS.includes(input.color) ? input.color : '',
      model: MODELS.includes(input.model) ? input.model : '',
    };
  }

  const fileOf = (id) => customAgents().find((a) => a.id === id)?.file;

  ipcMain.handle('agents:list', () => {
    // Beim Öffnen von „Agenten verwalten“ den neuesten Stand der Kollegen holen.
    try { if (geteilt && mirror()) return changed(); } catch { /* letzte Kopie bleibt */ }
    return state();
  });

  ipcMain.handle('agents:save', (_e, input) => {
    const existing = input?.id ? customAgents().find((a) => a.id === input.id) : null;
    if (input?.id && !existing) throw new Error('Diesen Agenten gibt es nicht mehr.');
    mustWriteAgents();
    const a = cleanInput(input || {}, existing);
    fs.mkdirSync(targetDir(), { recursive: true });
    fs.writeFileSync(existing?.file || path.join(targetDir(), `${a.id}.md`), agentMd(a));
    return { agent: a, state: changed() };
  });

  ipcMain.handle('agents:delete', async (_e, id) => {
    const file = fileOf(String(id));
    if (!file) return state();
    mustWriteAgents();
    deletedIds.add(String(id));
    // In den Papierkorb, nie endgültig (geteilt: verschwindet damit für alle Kollegen).
    try { await shell.trashItem(file); } catch { fs.unlinkSync(file); }
    return changed();
  });

  ipcMain.handle('agents:setHidden', (_e, { id, hidden }) => {
    if (!RESERVED.has(id) || id === 'claude') return state();
    const s = loadSettings();
    const set = new Set(s.hidden);
    if (hidden) set.add(id); else set.delete(id);
    fs.writeFileSync(settingsFile, JSON.stringify({ ...s, hidden: [...set] }, null, 2));
    return changed();
  });

  ipcMain.handle('agents:import', async () => {
    mustWriteAgents();
    const r = await dialog.showOpenDialog(getWin(), {
      title: 'Agenten importieren',
      filters: [{ name: 'Agent (Markdown)', extensions: ['md'] }],
      properties: ['openFile', 'multiSelections'],
    });
    if (r.canceled) return { state: state(), imported: [], skipped: [] };
    const imported = [];
    const skipped = [];
    for (const src of r.filePaths) {
      const a = parseAgent(src);
      if (!a) { skipped.push(path.basename(src)); continue; }
      // Über cleanInput laufen lassen, damit Kurzname und Felder sicher sind.
      try {
        const clean = cleanInput(a, null);
        fs.mkdirSync(targetDir(), { recursive: true });
        fs.writeFileSync(path.join(targetDir(), `${clean.id}.md`), agentMd(clean));
        imported.push(clean.label);
      } catch { skipped.push(path.basename(src)); }
    }
    return { state: changed(), imported, skipped };
  });

  ipcMain.handle('agents:reveal', (_e, id) => {
    const file = id ? fileOf(String(id)) : null;
    if (file) shell.showItemInFolder(file);
    else if (geteilt && sharedReady()) shell.openPath(geteilt.dir);
    else { fs.mkdirSync(agentsDir, { recursive: true }); shell.openPath(agentsDir); }
    return true;
  });

  // Eigene Agenten dieses Macs in den gemeinsamen Ordner kopieren (nur, was dort fehlt; überschreibt nichts).
  async function exportTo(dirTo) {
    fs.mkdirSync(dirTo, { recursive: true });
    const kopiert = [];
    const vorhanden = [];
    const have = new Set(readAgents(dirTo).map((a) => a.id));
    for (const a of readAgents(geteilt ? backupDir : agentsDir)) {
      const to = path.join(dirTo, `${a.id}.md`);
      if (have.has(a.id) || fs.existsSync(to)) { vorhanden.push(`Agent ${a.label}`); continue; }
      try { fs.writeFileSync(to, agentMd(a), { flag: 'wx' }); kopiert.push(`Agent ${a.label}`); } catch (e) { if (e.code === 'EEXIST') vorhanden.push(`Agent ${a.label}`); else throw e; }
    }
    return { kopiert, vorhanden };
  }

  // Von wissen.js: Teilen an ({ dir, ort, why }) oder aus (null). Gilt sofort.
  function setShared(next) {
    geteilt = next && typeof next.dir === 'string' ? next : null;
    try { reconcile(); } catch (e) { console.error('Eigene Agenten beiseitelegen/zurückholen:', e.message); }
    changed();
  }

  // Kollegen ändern Agenten, während die App läuft: jede Minute nachsehen (kleine Dateien).
  setInterval(() => {
    if (!geteilt) return;
    try { if (mirror()) changed(); } catch { /* Cloud gerade weg: letzte Kopie bleibt */ }
  }, 60 * 1000).unref?.();

  sync();
  return {
    teamDir,
    all,
    active,
    onChange: (fn) => listeners.push(fn),
    setShared,
    exportTo,
    // Kurznamen, die der Nutzer seit dem letzten Aufruf selbst gelöscht hat (einmalig abholen).
    takeDeleted: () => { const d = new Set(deletedIds); deletedIds.clear(); return d; },
  };
}
