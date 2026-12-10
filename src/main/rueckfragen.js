// Rückfragen von Claude: wie selbständig Claude in den Tabs arbeitet.
// Bertfinity schreibt <Datenordner>/claude-einstellungen.json; der Befehl `claude`
// in den Terminals bekommt sie per --settings (Variable BERTFINITY_SETTINGS).
// Sie enthält immer die Statuszeile und je nach Wahl Regeln für Rückfragen.
// Gilt ab dem nächsten Start von claude; geplante Aufgaben sind nicht betroffen.
const path = require('node:path');
const fs = require('node:fs');

// Heikle Befehle und Aktionen: Hier fragt Claude immer, auch im Auto-Modus
// (ask-Regeln greifen vor der automatischen Entscheidung).
const HEIKEL = [
  'Bash(rm)', 'Bash(rm *)', 'Bash(rmdir *)',
  'Bash(sudo *)',
  'Bash(git push)', 'Bash(git push *)', 'Bash(git reset --hard *)', 'Bash(git clean *)',
  'Bash(gh release *)', 'Bash(gh pr merge *)', 'Bash(gh repo delete *)',
  'Bash(npm publish *)',
  'Bash(scp *)', 'Bash(rsync *)', 'Bash(ssh *)', 'Bash(sftp *)', 'Bash(ftp *)',
  'Bash(launchctl *)', 'Bash(killall *)', 'Bash(diskutil *)',
  'mcp__claude_ai_Gmail__send_message', 'mcp__claude_ai_Gmail__reply', 'mcp__claude_ai_Gmail__forward',
];

const MODI = ['auto', 'heikel', 'befehle'];

module.exports = function rueckfragen({ dataDir, pluginDir }) {
  const prefsFile = path.join(dataDir, 'rueckfragen.json');
  const file = path.join(dataDir, 'claude-einstellungen.json');

  const modus = () => {
    try {
      const m = JSON.parse(fs.readFileSync(prefsFile, 'utf8')).modus;
      return MODI.includes(m) ? m : 'auto';
    } catch { return 'auto'; }
  };

  function write() {
    const base = JSON.parse(fs.readFileSync(path.join(pluginDir, 'statusline-settings.json'), 'utf8'));
    const m = modus();
    if (m === 'heikel') base.permissions = { ask: HEIKEL };
    if (m === 'befehle') base.permissions = { defaultMode: 'acceptEdits', ask: HEIKEL };
    try {
      fs.mkdirSync(dataDir, { recursive: true });
      fs.writeFileSync(file, JSON.stringify(base, null, 2));
    } catch (err) { console.error('Bertfinity: Claude-Einstellungen nicht geschrieben:', err.message); }
  }

  function setModus(m) {
    if (!MODI.includes(m)) return;
    try {
      fs.mkdirSync(dataDir, { recursive: true });
      fs.writeFileSync(prefsFile, JSON.stringify({ modus: m }, null, 2));
    } catch { /* egal */ }
    write();
  }

  write();
  // Fehlt die Datei (Schreibfehler), nimmt claude die reine Statuszeile wie früher.
  const settingsPath = () => (fs.existsSync(file) ? file : path.join(pluginDir, 'statusline-settings.json'));
  return { modus, setModus, settingsPath };
};
