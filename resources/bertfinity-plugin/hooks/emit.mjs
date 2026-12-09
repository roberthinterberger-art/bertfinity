#!/usr/bin/env node
// Leitet ein Hook-Ereignis von Claude Code an die Bertfinity-App weiter.
// Ohne BERTFINITY_SOCK (also außerhalb von Bertfinity) tut das Script nichts.
import net from 'node:net';

const sock = process.env.BERTFINITY_SOCK;
if (!sock) process.exit(0);

let input = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (c) => { input += c; });
process.stdin.on('end', () => {
  let ev;
  try { ev = JSON.parse(input); } catch { process.exit(0); }
  // Nur das Nötige für Lämpchen und Ausgabefeld weitergeben – keine Prompts oder Werkzeug-Inhalte.
  // Den Verlauf liest Bertfinity selbst aus der Datei, die Claude ohnehin schreibt.
  const msg = {
    t: Date.now(),
    tab: process.env.BERTFINITY_TAB,
    event: ev.hook_event_name,
    session_id: ev.session_id,
    source: ev.hook_event_name === 'SessionStart' ? ev.source : undefined,
    agent_id: ev.agent_id,
    agent_type: ev.agent_type,
    tool_name: ev.tool_name,
    notification_type: ev.notification_type,
    subagent_type: ev.tool_input?.subagent_type,
    transcript: ev.agent_id ? undefined : ev.transcript_path,
    cwd: ev.agent_id ? undefined : ev.cwd, // damit Bertfinity das Gespräch nach einem Neustart im richtigen Ordner fortsetzt
  };
  const c = net.createConnection(sock, () => c.end(JSON.stringify(msg) + '\n'));
  c.on('error', () => process.exit(0));
  c.on('close', () => process.exit(0));
  setTimeout(() => process.exit(0), 1500).unref();
});
