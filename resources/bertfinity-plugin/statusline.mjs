#!/usr/bin/env node
// Statuszeile von Claude Code in Bertfinity.
// 1. Gibt die Nutzungslimits (5-Stunden-Fenster und Woche) an die App weiter,
//    damit sie über den Skills als kleine Balken erscheinen.
// 2. Ruft danach die eigene Statuszeile des Nutzers auf, falls eine eingerichtet ist,
//    damit sie in Bertfinity genauso aussieht wie sonst.
import net from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

let input = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (c) => { input += c; });
process.stdin.on('end', async () => {
  let ev = {};
  try { ev = JSON.parse(input); } catch { /* ohne Daten nur die Nutzer-Statuszeile */ }
  await Promise.all([sendLimits(ev.rate_limits), runUserStatusLine(ev)]);
  process.exit(0);
});
setTimeout(() => process.exit(0), 4000).unref();

function sendLimits(rl) {
  const sock = process.env.BERTFINITY_SOCK;
  if (!sock || !rl || (!rl.five_hour && !rl.seven_day)) return Promise.resolve();
  const pick = (w) => (w && typeof w.used_percentage === 'number'
    ? { used: w.used_percentage, resets_at: w.resets_at } : undefined);
  const msg = { t: Date.now(), event: 'RateLimits', five_hour: pick(rl.five_hour), seven_day: pick(rl.seven_day) };
  return new Promise((resolve) => {
    const c = net.createConnection(sock, () => c.end(JSON.stringify(msg) + '\n'));
    c.on('error', resolve);
    c.on('close', resolve);
  });
}

// Statuszeile aus den Einstellungen des Nutzers (spätere Datei gewinnt, wie bei Claude Code).
function userStatusCommand(cwd) {
  const files = [
    path.join(os.homedir(), '.claude', 'settings.json'),
    ...(cwd ? [path.join(cwd, '.claude', 'settings.json'), path.join(cwd, '.claude', 'settings.local.json')] : []),
  ];
  let cmd = null;
  for (const f of files) {
    try {
      const s = JSON.parse(fs.readFileSync(f, 'utf8'));
      if (s.statusLine?.type === 'command' && s.statusLine.command) cmd = s.statusLine.command;
    } catch { /* Datei fehlt oder ist kein JSON */ }
  }
  return cmd && !cmd.includes('statusline.mjs') ? cmd : null;
}

function runUserStatusLine(ev) {
  const cwd = ev.workspace?.current_dir || ev.cwd || process.cwd();
  const cmd = userStatusCommand(cwd);
  if (!cmd) return Promise.resolve();
  return new Promise((resolve) => {
    const env = { ...process.env };
    delete env.ELECTRON_RUN_AS_NODE;
    let p;
    try { p = spawn('/bin/sh', ['-c', cmd], { cwd: fs.existsSync(cwd) ? cwd : os.homedir(), env, stdio: ['pipe', 'inherit', 'ignore'] }); }
    catch { resolve(); return; }
    p.on('error', resolve);
    p.on('close', resolve);
    p.stdin.on('error', () => {});
    p.stdin.end(input);
    setTimeout(() => { try { p.kill(); } catch {} resolve(); }, 3500).unref();
  });
}
