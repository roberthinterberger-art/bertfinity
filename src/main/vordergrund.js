// Bertfinity – Läuft in diesem Terminal vorn wirklich Claude Code? Für „In Claude öffnen“ (Schnittstelle für Kollegen):
// Text von Kollegen darf nie in eine Befehlszeile oder ein anderes Programm geraten. Darum umgekehrt gefragt als bei
// pty:atShell: true nur, wenn das Programm im Vordergrund nachweislich Claude ist, bei jedem Zweifel false.
const path = require('node:path');
const { execFile } = require('node:child_process');

const aus = (befehl, args) => new Promise((resolve) => { execFile(befehl, args, { timeout: 3000, maxBuffer: 4e6, env: { LC_ALL: 'C' } }, (_err, out) => resolve(String(out || ''))); });

async function istClaude(shellPid) {
  if (!Number.isInteger(shellPid) || shellPid < 2) return false;
  const tty = (await aus('/bin/ps', ['-p', String(shellPid), '-o', 'tty='])).trim();
  if (!/^ttys\d+$/.test(tty)) return false;
  // Alle Programme dieses Terminals; die Vordergrund-Gruppe (tpgid) bekommt die Tastatur.
  const alle = (await aus('/bin/ps', ['-t', tty, '-o', 'pid=,ppid=,pgid=,tpgid=,args='])).split('\n')
    .map((z) => z.match(/^\s*(\d+)\s+(\d+)\s+(\d+)\s+(-?\d+)\s+(.*)$/)).filter(Boolean)
    .map((m) => ({ pid: +m[1], ppid: +m[2], pgid: +m[3], tpgid: +m[4], args: m[5] }));
  const vorn = alle.find((x) => x.pid === x.tpgid);
  if (!vorn || vorn.pid === shellPid) return false;
  // „claude … | less“: Die Tastatur gehört dann vielleicht dem anderen Programm. „claude -p“ liest keine Eingaben.
  if (alle.some((x) => x.pgid === vorn.pid && x.pid !== vorn.pid && x.ppid === vorn.ppid)) return false;
  if (/\s(?:-p|--print)(?:[\s=]|$)/.test(vorn.args)) return false;
  // Welche Datei läuft da? Der Name in der Prozessliste ließe sich frei setzen, die Datei nicht.
  const datei = (await aus('/usr/sbin/lsof', ['-a', '-p', String(vorn.pid), '-d', 'txt', '-Fn'])).match(/^n(\/.*)$/m)?.[1] || '';
  const name = path.basename(datei);
  if (name === 'claude' || /\/claude\/versions\/[^/]+$/.test(datei)) return true;
  // Über npm installiert läuft Claude in Node; es nennt sich dort selbst „claude“.
  return /^(?:node|bun)$/.test(name) && /^claude(?:\s|$)|\/@anthropic-ai\/claude-code\/|^\S*(?:node|bun)\s+\S*\/bin\/claude(?:\s|$)/.test(vorn.args);
}

module.exports = { istClaude };
