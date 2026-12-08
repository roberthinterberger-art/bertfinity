// Bertfinity – Agenten verwalten: eingebaute ausblenden, eigene anlegen/bearbeiten/löschen.
// Eigene Agenten liegen als agents/*.md in einem zweiten Plugin ("mein-team") im
// Datenordner. Die .md-Dateien sind die Quelle: wer eine Datei dort hineinlegt
// (oder importiert), hat den Agenten. Daraus wird auch der Rat-Skill "Mein Team" erzeugt.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const TEAM_PLUGIN = 'mein-team';
// Die eingebauten Agenten aus dem Bertfinity-Plugin (ihr Aussehen steht in renderer/agents.js).
const BUILTIN = [
  { id: 'design', label: 'Design', description: 'Gestaltung: UI, Layout, Farben, Typografie, Logos' },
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
  const listeners = [];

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
    for (const line of m[1].split(/\r?\n/)) {
      const kv = line.match(/^([a-zA-Z-]+):\s*(.*)$/);
      if (!kv) continue;
      let v = kv[2].trim();
      if (v.startsWith('"')) { try { v = JSON.parse(v); } catch { v = v.slice(1, -1); } } else v = v.replace(/^'|'$/g, '');
      fm[kv[1]] = String(v);
    }
    const id = fm.name;
    if (!id || !ID_RE.test(id) || RESERVED.has(id)) return null;
    return {
      id,
      label: (fm.label || id.replace(/^\w/, (c) => c.toUpperCase())).slice(0, 40),
      description: fm.description || '',
      tools: fm.tools || '',
      color: COLORS.includes(fm['bf-color']) ? fm['bf-color'] : CC_COLORS.includes(fm.color) ? fm.color : '',
      model: MODELS.includes(fm.model) ? fm.model : '',
      instructions: m[2].trim(),
    };
  }

  const q = (s) => JSON.stringify(String(s).replace(/[\r\n]+/g, ' ').trim());
  function agentMd(a) {
    return [
      '---',
      `name: ${a.id}`,
      `label: ${q(a.label)}`,
      `description: ${q(a.description)}`,
      ...(a.tools ? [`tools: ${a.tools}`] : []),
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

  function customAgents() {
    migrateReserved();
    let files = [];
    try { files = fs.readdirSync(agentsDir).filter((f) => f.endsWith('.md')).sort(); } catch { /* noch keiner */ }
    const seen = new Set();
    const out = [];
    for (const f of files) {
      const a = parseAgent(path.join(agentsDir, f));
      if (!a || seen.has(a.id)) continue;
      seen.add(a.id);
      a.file = path.join(agentsDir, f);
      out.push(a);
    }
    return out.sort((x, y) => x.label.localeCompare(y.label, 'de'));
  }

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
    return { builtin, custom, seoInstalled: seoInstalled(), teamDir };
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
    const lines = list.map((a) => `**${a.label}:** <1–2 Sätze>`).join('\n');
    return `---
name: rat
description: Der Rat (Mein Team) – befragt alle Agenten des Bertfinity-Teams (${list.map((a) => a.label).join(', ')}) parallel zu einer Frage und fasst ihre Sichtweisen zu einer Empfehlung zusammen. Use when the user asks the council / "Rat fragen" in team mode.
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
    else if (!/^[\w\s,()*:./-]*$/.test(tools)) throw new Error('Ungültige Werkzeug-Liste.');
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

  ipcMain.handle('agents:list', () => state());

  ipcMain.handle('agents:save', (_e, input) => {
    const existing = input?.id ? customAgents().find((a) => a.id === input.id) : null;
    if (input?.id && !existing) throw new Error('Diesen Agenten gibt es nicht mehr.');
    const a = cleanInput(input || {}, existing);
    fs.mkdirSync(agentsDir, { recursive: true });
    fs.writeFileSync(existing?.file || path.join(agentsDir, `${a.id}.md`), agentMd(a));
    return { agent: a, state: changed() };
  });

  ipcMain.handle('agents:delete', (_e, id) => {
    const file = fileOf(String(id));
    if (!file) return state();
    fs.unlinkSync(file);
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
        fs.mkdirSync(agentsDir, { recursive: true });
        fs.writeFileSync(path.join(agentsDir, `${clean.id}.md`), agentMd(clean));
        imported.push(clean.label);
      } catch { skipped.push(path.basename(src)); }
    }
    return { state: changed(), imported, skipped };
  });

  ipcMain.handle('agents:reveal', (_e, id) => {
    const file = id ? fileOf(String(id)) : null;
    if (file) shell.showItemInFolder(file);
    else { fs.mkdirSync(agentsDir, { recursive: true }); shell.openPath(agentsDir); }
    return true;
  });

  sync();
  return {
    teamDir,
    all,
    active,
    onChange: (fn) => listeners.push(fn),
  };
}
