// Rückfragen von Claude: wie selbständig Claude in den Tabs arbeitet.
// Bertfinity schreibt <Datenordner>/claude-einstellungen.json; der Befehl `claude`
// in den Terminals bekommt sie per --settings (Variable BERTFINITY_SETTINGS).
// Sie enthält immer die Statuszeile und je nach Wahl Regeln für Rückfragen.
// Gilt ab dem nächsten Start von claude; geplante Aufgaben sind nicht betroffen.
// Dazu kommen Regeln anderer Teile (setExtra), z. B. für die Lightroom-Anbindung (lightroom.js).
const path = require('node:path');
const fs = require('node:fs');

// Heikle Befehle und Aktionen: Hier fragt Claude immer, auch im Auto-Modus
// (ask-Regeln greifen vor der automatischen Entscheidung).
const HEIKEL = [
  'Bash(rm)', 'Bash(rm *)', 'Bash(rmdir *)', 'Bash(unlink *)', 'Bash(trash *)', 'Bash(find * -delete*)',
  'Bash(sudo *)',
  'Bash(git push)', 'Bash(git push *)', 'Bash(git * push*)', 'Bash(git reset --hard *)', 'Bash(git clean *)',
  'Bash(gh release *)', 'Bash(gh pr merge *)', 'Bash(gh repo delete *)',
  'Bash(npm publish *)',
  'Bash(npx *)', 'Bash(brew install *)', 'Bash(pip install *)', 'Bash(pip3 install *)', 'Bash(python3 -m pip install *)', 'Bash(brew upgrade *)', 'Bash(brew reinstall *)',
  'Bash(curl * -T *)', 'Bash(curl * --upload-file *)',
  'Bash(scp *)', 'Bash(rsync *)', 'Bash(ssh *)', 'Bash(sftp *)', 'Bash(ftp *)',
  'Bash(launchctl *)', 'Bash(killall *)', 'Bash(diskutil *)', 'Bash(osascript *)',
  'mcp__blender__execute_blender_code', // führt beliebiges Python aus
  'mcp__claude_ai_Gmail__send_message', 'mcp__claude_ai_Gmail__reply', 'mcp__claude_ai_Gmail__forward',
  'mcp__claude_ai_Gmail__trash_message', 'mcp__claude_ai_Gmail__trash_thread',
  'mcp__claude_ai_Gmail__delete_draft', 'mcp__claude_ai_Gmail__delete_label',
];

const MODI = ['auto', 'heikel', 'befehle'];

module.exports = function rueckfragen({ dataDir, pluginDir }) {
  const prefsFile = path.join(dataDir, 'rueckfragen.json');
  const file = path.join(dataDir, 'claude-einstellungen.json');

  let extra = () => null; // () => ({ allow: [], deny: [] }) | null

  const modus = () => {
    try {
      const m = JSON.parse(fs.readFileSync(prefsFile, 'utf8')).modus;
      return MODI.includes(m) ? m : 'auto';
    } catch { return 'auto'; }
  };

  // Über Temp-Datei und Umbenennen: claude liest nie eine halbe Datei, eine
  // Verknüpfung an der Stelle wird ersetzt statt überschrieben.
  // Scheitert es, bleibt die alte Datei (ohne sie startet claude nicht) und
  // setModus() stellt die vorige Wahl wieder her, damit Menü und Datei passen.
  function write() {
    const tmp = `${file}.${process.pid}.tmp`;
    try {
      const base = JSON.parse(fs.readFileSync(path.join(pluginDir, 'statusline-settings.json'), 'utf8'));
      const m = modus();
      if (m === 'heikel') base.permissions = { ask: HEIKEL };
      if (m === 'befehle') base.permissions = { defaultMode: 'acceptEdits', ask: HEIKEL };
      const x = extra();
      if (x) {
        base.permissions = base.permissions || {};
        if (x.allow?.length) base.permissions.allow = [...(base.permissions.allow || []), ...x.allow];
        if (x.deny?.length) base.permissions.deny = [...(base.permissions.deny || []), ...x.deny];
      }
      fs.mkdirSync(dataDir, { recursive: true });
      fs.writeFileSync(tmp, JSON.stringify(base, null, 2), { mode: 0o600 });
      fs.renameSync(tmp, file);
      return true;
    } catch (err) {
      console.error('Bertfinity: Claude-Einstellungen nicht geschrieben:', err.message);
      try { fs.rmSync(tmp, { force: true }); } catch { /* egal */ }
      return false;
    }
  }

  const savePrefs = (m) => {
    try {
      fs.mkdirSync(dataDir, { recursive: true });
      fs.writeFileSync(prefsFile, JSON.stringify({ modus: m }, null, 2));
      return true;
    } catch { return false; }
  };

  function setModus(m) {
    if (!MODI.includes(m)) return false;
    const vorher = modus();
    if (savePrefs(m) && write()) return true;
    savePrefs(vorher);
    return false;
  }

  write();
  // Fehlt die Datei (nie geschrieben), nimmt claude die reine Statuszeile wie früher.
  const settingsPath = () => (fs.existsSync(file) ? file : path.join(pluginDir, 'statusline-settings.json'));
  const setExtra = (fn) => { extra = fn; write(); };
  return { modus, setModus, settingsPath, setExtra, refresh: write };
};
