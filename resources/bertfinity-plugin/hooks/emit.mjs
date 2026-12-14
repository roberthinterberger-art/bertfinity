#!/usr/bin/env node
// Leitet ein Hook-Ereignis von Claude Code an die Bertfinity-App weiter.
// Ohne BERTFINITY_SOCK (also außerhalb von Bertfinity) tut das Script nichts.
import net from 'node:net';
import path from 'node:path';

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
    // Nur die Fehlerart (z. B. rate_limit), nicht den Fehlertext: daraus macht die App einen deutschen Hinweis.
    error: ev.hook_event_name === 'StopFailure' && typeof ev.error === 'string' ? ev.error.slice(0, 40) : undefined,
    subagent_type: ev.tool_input?.subagent_type,
    transcript: ev.agent_id ? undefined : ev.transcript_path,
    cwd: ev.agent_id ? undefined : ev.cwd, // damit Bertfinity das Gespräch nach einem Neustart im richtigen Ordner fortsetzt
  };
  // Fortschritts-Streifen: Schreibt Claude eine Auftragsmappe, nur ihren Dateinamen melden (kein Inhalt).
  // Bertfinity liest die Mappe dann selbst aus dem Agentur-Ordner.
  const agentur = process.env.BERTFINITY_AGENTUR;
  const fp = ev.tool_input?.file_path;
  if (ev.hook_event_name === 'PostToolUse' && /^(Write|Edit|MultiEdit)$/.test(ev.tool_name || '') && agentur && typeof fp === 'string'
      && path.dirname(path.resolve(fp)) === path.join(path.resolve(agentur), 'auftraege')) {
    const name = path.basename(fp);
    if (/^[\w.,()äöüÄÖÜß-]{1,120}\.md$/.test(name) && !name.startsWith('.')) msg.mappe = name;
  }
  const c = net.createConnection(sock, () => c.end(JSON.stringify(msg) + '\n'));
  c.on('error', () => process.exit(0));
  c.on('close', () => process.exit(0));
  setTimeout(() => process.exit(0), 1500).unref();
});
