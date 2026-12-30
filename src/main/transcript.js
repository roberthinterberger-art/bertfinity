// Bertfinity – liest Claudes Gesprächsverlauf (JSONL) für das Ausgabefeld.
// Gibt nur das weiter, was die Ansicht zeigt: Nachrichten, Antworttexte, kurze Werkzeug-Angaben.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const roots = () => [
  path.join(os.homedir(), '.claude', 'projects'),
  ...(process.env.CLAUDE_CONFIG_DIR ? [path.join(process.env.CLAUDE_CONFIG_DIR, 'projects')] : []),
].map((r) => path.resolve(r) + path.sep);

function allowed(p) {
  if (typeof p !== 'string' || !p.endsWith('.jsonl')) return false;
  const abs = path.resolve(p);
  return roots().some((r) => abs.startsWith(r));
}

const short = (s, n = 200) => {
  s = String(s ?? '').replace(/\s+/g, ' ').trim();
  return s.length > n ? s.slice(0, n - 1) + '…' : s;
};

// Kurze, lesbare Angabe zu einem Werkzeugaufruf.
function toolDetail(name, input = {}) {
  const base = (p) => (p ? path.basename(String(p)) : '');
  switch (name) {
    case 'Bash': return short(input.description || input.command);
    case 'Read': case 'Write': case 'Edit': case 'NotebookEdit': return base(input.file_path || input.notebook_path);
    case 'Grep': case 'Glob': return short(input.pattern, 80);
    case 'WebSearch': return short(input.query, 120);
    case 'WebFetch': return short(input.url, 120);
    case 'Agent': case 'Task': return short(input.description || input.subagent_type, 120);
    case 'Skill': return short(input.skill, 80);
    default: return short(input.description || '', 120);
  }
}

// Voller Pfad bei Datei-Werkzeugen (zum Anklicken im Ausgabefeld)
function toolFile(name, input = {}) {
  if (!/^(Read|Write|Edit|NotebookEdit)$/.test(name)) return undefined;
  const p = input.file_path || input.notebook_path;
  return typeof p === 'string' && path.isAbsolute(p) ? p : undefined;
}

// Was der Mensch geschrieben hat (keine Einschübe des Systems).
function userText(content) {
  let text = '';
  let images = 0;
  if (typeof content === 'string') text = content;
  else if (Array.isArray(content)) {
    if (content.some((b) => b.type === 'tool_result')) return null;
    for (const b of content) {
      if (b.type === 'text') text += (text ? '\n' : '') + b.text;
      if (b.type === 'image') images++;
    }
  } else return null;
  const cmd = text.match(/<command-name>([^<]*)<\/command-name>/);
  if (cmd) {
    const args = text.match(/<command-args>([^<]*)<\/command-args>/);
    return `${cmd[1].trim()}${args?.[1].trim() ? ' ' + args[1].trim() : ''}`;
  }
  if (/^\s*<(local-command|system-reminder|task-notification|bash-|user-memory)/.test(text)) return null;
  if (/^\[Image: original/.test(text.trim()) && !images) return null;
  text = text.trim();
  if (images) text = (text ? text + '\n' : '') + (images === 1 ? '[Bild]' : `[${images} Bilder]`);
  return text || null;
}

function parse(line) {
  let d;
  try { d = JSON.parse(line); } catch { return []; }
  if (d.isSidechain || d.isMeta) return [];
  // Warteschlange: Nachrichten, die geschickt wurden, während Claude noch arbeitet.
  // Einträge vom System (z. B. <task-notification>) zählen mit, damit „dequeue“ den richtigen trifft.
  if (d.type === 'queue-operation') {
    const text = typeof d.content === 'string' ? d.content : '';
    if (d.operation === 'enqueue') return [{ k: 'queue', op: 'add', text, hidden: !text.trim() || /^\s*</.test(text) }];
    if (d.operation === 'remove') return [{ k: 'queue', op: 'remove', text }];
    if (d.operation === 'dequeue') return [{ k: 'queue', op: 'shift' }];
    if (/^(clear|popAll)$/.test(d.operation)) return [{ k: 'queue', op: 'clear' }];
    return [];
  }
  // Mitten in Claudes Arbeit übernommene Nachricht: steht nur als Anhang im Verlauf.
  if (d.type === 'attachment' && d.attachment?.type === 'queued_command') {
    const a = d.attachment;
    if (a.origin?.kind && a.origin.kind !== 'human') return [];
    const text = typeof a.prompt === 'string' ? userText(a.prompt) : null;
    return text ? [{ k: 'user', text, id: d.uuid }] : [];
  }
  if (!d.message) return [];
  const content = d.message.content;
  if (d.type === 'user') {
    if (d.origin && d.origin.kind && d.origin.kind !== 'human') return [];
    const text = userText(content);
    return text ? [{ k: 'user', text, id: d.uuid }] : [];
  }
  if (d.type === 'assistant' && Array.isArray(content)) {
    const out = [];
    for (const b of content) {
      if (b.type === 'text' && b.text.trim()) out.push({ k: 'text', text: b.text, id: d.uuid });
      if (b.type === 'tool_use') out.push({ k: 'tool', name: b.name, detail: toolDetail(b.name, b.input), roh: b.name === 'Bash' && !b.input?.description, file: toolFile(b.name, b.input), id: b.id });
    }
    return out;
  }
  return [];
}

// Liest ab offset alle vollständigen Zeilen. size < offset heißt: Datei neu angelegt.
function read(p, offset = 0) {
  if (!allowed(p)) return { error: 'nicht erlaubt' };
  let fd;
  try {
    fd = fs.openSync(p, 'r');
    const size = fs.fstatSync(fd).size;
    if (size < offset) offset = 0;
    if (size === offset) return { items: [], offset, reset: offset === 0 };
    const buf = Buffer.alloc(size - offset);
    fs.readSync(fd, buf, 0, buf.length, offset);
    const end = buf.lastIndexOf(10); // letzte vollständige Zeile
    if (end < 0) return { items: [], offset };
    const items = [];
    for (const line of buf.subarray(0, end).toString('utf8').split('\n')) {
      if (line) items.push(...parse(line));
    }
    return { items, offset: offset + end + 1 };
  } catch (e) {
    return e.code === 'ENOENT' ? { items: [], offset: 0, missing: true } : { error: e.message };
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

// ---------- Frühere Gespräche eines Projektordners ----------
// Claude legt sie unter ~/.claude/projects/<Ordnerpfad, Sonderzeichen als „-“>/<id>.jsonl ab.
// Sehr lange Pfade kürzt Claude und hängt etwas an: dann zählt der Anfang des Namens.
const SID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

function projectDirs(cwd) {
  const name = String(cwd).replace(/[^a-zA-Z0-9]/g, '-');
  const out = [];
  for (const root of roots()) {
    const exact = path.join(root, name);
    if (fs.existsSync(exact)) { out.push(exact); continue; }
    if (name.length <= 200) continue;
    try {
      for (const d of fs.readdirSync(root)) if (d.startsWith(name.slice(0, 200))) out.push(path.join(root, d));
    } catch { /* kein Ordner */ }
  }
  return out;
}

// Anfang und Ende einer (womöglich großen) Verlaufsdatei lesen.
function readEnds(file, size) {
  const HEAD = 1024 * 1024, TAIL = 512 * 1024;
  const fd = fs.openSync(file, 'r');
  try {
    const take = (pos, len) => { const b = Buffer.alloc(len); const n = fs.readSync(fd, b, 0, len, pos); return b.toString('utf8', 0, n); };
    if (size <= HEAD + TAIL) return { head: take(0, size), tail: '' };
    return { head: take(0, HEAD), tail: take(size - TAIL, TAIL) };
  } finally { fs.closeSync(fd); }
}

function lastTitle(text) {
  let custom = null, ai = null;
  for (const line of text.split('\n')) {
    if (line.includes('"custom-title"')) { try { const d = JSON.parse(line); if (d.customTitle) custom = d.customTitle; } catch { /* halbe Zeile */ } }
    else if (line.includes('"ai-title"')) { try { const d = JSON.parse(line); if (d.aiTitle) ai = d.aiTitle; } catch { /* halbe Zeile */ } }
  }
  return custom || ai;
}

function summarize(file, stat) {
  const { head, tail } = readEnds(file, stat.size);
  let first = null, cwd = null;
  for (const line of head.split('\n')) {
    if (!line.startsWith('{')) continue;
    let d;
    try { d = JSON.parse(line); } catch { continue; }
    if (!cwd && typeof d.cwd === 'string') cwd = d.cwd;
    if (!first && d.type === 'user' && !d.isMeta && !d.isSidechain) first = userText(d.message?.content);
    if (first && cwd) break;
  }
  if (!first) return null; // noch nichts geschrieben: kein Gespräch zum Fortsetzen
  const title = lastTitle(tail) || lastTitle(head) || first;
  return { title: short(title, 90), first: short(first, 140), cwd };
}

function history(cwd, limit = 12) {
  if (typeof cwd !== 'string' || !path.isAbsolute(cwd)) return [];
  const files = [];
  for (const dir of projectDirs(cwd)) {
    let names = [];
    try { names = fs.readdirSync(dir); } catch { continue; }
    for (const n of names) {
      if (!n.endsWith('.jsonl') || !SID.test(n.slice(0, -6))) continue;
      const file = path.join(dir, n);
      try { const st = fs.statSync(file); if (st.isFile()) files.push({ file, id: n.slice(0, -6), st }); } catch { /* weg */ }
    }
  }
  files.sort((a, b) => b.st.mtimeMs - a.st.mtimeMs);
  const out = [];
  for (const f of files) {
    if (out.length >= limit) break;
    let s = null;
    try { s = summarize(f.file, f.st); } catch { /* unlesbar: auslassen */ }
    if (s) out.push({ id: f.id, transcript: f.file, cwd: s.cwd || cwd, title: s.title, first: s.first, time: f.st.mtimeMs });
  }
  return out;
}

// ---------- Wie voll ist Claudes Gedächtnis im Gespräch? ----------
// Die letzte Antwort im Hauptgespräch nennt, wie viel Text Claude dafür lesen musste
// (Tokens). Nach /compact zählt erst die nächste Antwort.
function context(p) {
  if (!allowed(p)) return 0;
  let fd;
  try {
    fd = fs.openSync(p, 'r');
    const size = fs.fstatSync(fd).size;
    const len = Math.min(size, 1024 * 1024);
    const buf = Buffer.alloc(len);
    fs.readSync(fd, buf, 0, len, size - len);
    const lines = buf.toString('utf8').split('\n');
    for (let i = lines.length - 1; i >= 0; i--) {
      const line = lines[i];
      if (line.includes('"compact_boundary"')) return 0;
      if (!line.includes('"usage"') || !line.includes('"assistant"')) continue;
      let d;
      try { d = JSON.parse(line); } catch { continue; }
      if (d.type !== 'assistant' || d.isSidechain) continue;
      const u = d.message?.usage;
      if (!u) continue;
      return (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0);
    }
    return 0;
  } catch {
    return 0;
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

module.exports = { read, history, context };
