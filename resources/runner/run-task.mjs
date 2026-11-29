#!/usr/bin/env node
// Bertfinity – führt eine tägliche Agenten-Aufgabe im Hintergrund aus.
// Aufruf (durch launchd oder „Jetzt ausführen“): node run-task.mjs <datenordner> <aufgaben-id>
// Schreibt einen Bericht ins Postfach und zeigt eine macOS-Mitteilung.
import fs from 'node:fs';
import path from 'node:path';
import { spawn, execFile } from 'node:child_process';

const [dataDir, taskId] = process.argv.slice(2);
if (!dataDir || !taskId) { console.error('Aufruf: run-task.mjs <datenordner> <aufgaben-id>'); process.exit(2); }

const cfg = JSON.parse(fs.readFileSync(path.join(dataDir, 'tasks.json'), 'utf8'));
const task = cfg.tasks.find((t) => t.id === taskId);
if (!task) { console.error('Aufgabe nicht gefunden:', taskId); process.exit(1); }
if (!task.enabled && !process.env.BF_FORCE) process.exit(0);

const inbox = path.join(dataDir, 'inbox');
fs.mkdirSync(inbox, { recursive: true });

// Rechte: Standard ist nur lesen (im Projektordner) und im Web suchen.
// Mit dontAsk wird alles abgelehnt, was nicht ausdrücklich erlaubt ist – also auch
// Lesen außerhalb des Projektordners. Geheimnisse sind zusätzlich gesperrt.
const SECRETS = ['~/.ssh/**', '~/.aws/**', '~/.gnupg/**', '~/.config/gh/**', '~/.netrc', '~/.npmrc',
  '~/.claude/.credentials.json', '~/Library/Keychains/**', '**/.env', '**/.env.*'].map((p) => `Read(${p})`);
const READ_ONLY = ['WebSearch', 'WebFetch', 'Skill', 'Agent']; // Read/Glob/Grep laufen im Projektordner ohnehin
const allowed = task.allowWrite ? [...READ_ONLY, 'Edit(./**)', 'Bash'] : READ_ONLY;
const denied = [...SECRETS, ...(task.allowWrite ? [] : ['Write', 'Edit', 'Bash', 'NotebookEdit'])];

// Agentenliste stammt aus Bertfinity (tasks.json); ältere Dateien haben noch keine.
const team = Array.isArray(cfg.agents) && cfg.agents.length ? cfg.agents
  : ['design', 'code', 'seo', 'redaktion', 'research', 'qa'].map((id) => ({ id, type: `bertfinity:${id}`, label: id }));
const agentType = team.find((a) => a.id === task.agent)?.type || `bertfinity:${task.agent}`;

const today = new Date().toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const prompt = [
  `Heute ist ${today}. Dies ist eine geplante, unbeaufsichtigte Aufgabe aus Bertfinity – niemand kann Rückfragen beantworten.`,
  `Projektordner: ${task.cwd}`,
  '',
  ...(task.agent === 'claude' ? [
    'Du bist die Leitung des Bertfinity-Teams. Verteile die Arbeit mit dem Agent-Werkzeug an die passenden Agenten',
    'und fasse ihre Ergebnisse zusammen. Setz nur die Agenten ein, die die Aufgabe wirklich braucht. Dein Team:',
    ...team.map((a) => `- ${a.type} – ${a.label}${a.description ? `: ${a.description}` : ''}`),
    '',
  ] : []),
  `Aufgabe: ${task.prompt}`,
  '',
  'Schreib als Ergebnis einen kurzen Bericht auf Deutsch in Markdown:',
  '- erste Zeile: eine Überschrift (# …), die das Wichtigste in wenigen Worten sagt',
  '- dann die Funde als Liste, jeweils mit Quelle (URL) und einem Satz, warum es für das Projekt relevant ist',
  '- am Ende „Vorschlag:“ mit dem sinnvollsten nächsten Schritt',
  'Wenn es heute nichts wirklich Relevantes gibt, sag das ehrlich in zwei Sätzen statt aufzufüllen.',
].join('\n');

const args = [
  '-p',
  '--plugin-dir', cfg.pluginDir,
  ...(cfg.teamPluginDir && fs.existsSync(cfg.teamPluginDir) ? ['--plugin-dir', cfg.teamPluginDir] : []),
  // Claude (Leitung) läuft ohne festen Agenten und setzt die anderen selbst ein.
  ...(task.agent === 'claude' ? [] : ['--agent', agentType]),
  ...(task.model ? ['--model', task.model] : []),
  '--output-format', 'json',
  '--no-session-persistence',
  // Fremde Projekte dürfen nichts mitbringen: keine Projekt-Einstellungen, Hooks oder MCP-Server.
  '--setting-sources', 'user',
  '--strict-mcp-config',
  '--permission-mode', 'dontAsk',
  '--allowedTools', allowed.join(','),
  ...(denied.length ? ['--disallowedTools', denied.join(',')] : []),
  '--', prompt,
];

const started = Date.now();
const env = { ...process.env, PATH: cfg.path || process.env.PATH, BERTFINITY_TASK: task.id };
delete env.ELECTRON_RUN_AS_NODE; // galt nur für diesen Läufer
delete env.BERTFINITY_SOCK; // keine Lämpchen-Meldungen aus dem Hintergrund
const child = spawn(cfg.claudePath || 'claude', args, {
  cwd: fs.existsSync(task.cwd) ? task.cwd : process.env.HOME,
  env,
  stdio: ['ignore', 'pipe', 'pipe'],
});
let out = '';
let err = '';
child.stdout.on('data', (d) => { out += d; });
child.stderr.on('data', (d) => { err += d; });
const killer = setTimeout(() => child.kill('SIGTERM'), (task.timeoutMin || (task.agent === 'claude' ? 30 : 15)) * 60_000);

let finished = false;
child.on('error', (e) => finish(127, `claude konnte nicht gestartet werden (${e.code || e.message}). Pfad: ${cfg.claudePath || 'claude'}`));
child.on('close', (code) => finish(code));

function finish(code, startError) {
  if (finished) return;
  finished = true;
  clearTimeout(killer);
  if (startError) err = startError;
  let text = '';
  let ok = code === 0;
  let cost;
  try {
    const res = JSON.parse(out);
    text = res.result || '';
    ok = ok && !res.is_error;
    cost = res.total_cost_usd;
  } catch {
    text = out.trim();
  }
  if (!ok) text = `# Aufgabe fehlgeschlagen\n\n${text || err.trim() || `Exit-Code ${code}`}`;

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const id = `${stamp}_${task.agent}_${task.id}`;
  const title = (text.match(/^#\s+(.+)$/m)?.[1] || task.prompt).slice(0, 140);
  fs.writeFileSync(path.join(inbox, `${id}.md`), text + '\n');
  fs.writeFileSync(path.join(inbox, `${id}.json`), JSON.stringify({
    id, taskId: task.id, agent: task.agent, title, ok,
    created: new Date().toISOString(), seconds: Math.round((Date.now() - started) / 1000),
    cost, cwd: task.cwd, read: false,
  }, null, 2));

  // macOS-Mitteilung
  const label = task.agentLabel || task.agent;
  const msg = ok ? title : 'Aufgabe fehlgeschlagen';
  execFile('/usr/bin/osascript', [
    '-e', 'on run argv', '-e', 'display notification (item 1 of argv) with title (item 2 of argv)', '-e', 'end run',
    msg, `Bertfinity · ${label}`,
  ], () => process.exit(ok ? 0 : 1));
}
