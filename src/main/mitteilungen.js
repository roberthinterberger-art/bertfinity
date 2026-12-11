// Mitteilungen: macOS-Mitteilung und Zahl am Dock-Symbol, wenn Claude in einem Tab fertig ist,
// auf eine Freigabe oder Rückfrage wartet oder mit einem Fehler abbricht. Nur, wenn das
// Bertfinity-Fenster nicht vorn liegt.
// Die Oberfläche entscheidet, wann ein Tab etwas zu melden hat (je Tab und Art höchstens eine
// Mitteilung, bis der Tab angesehen wurde), und meldet die Zahl der ungesehenen Tabs.
// Einstellung im Datenordner: mitteilungen.json { mitteilungen, dock, ton } (Menü „Bertfinity“).
// Geplante Aufgaben melden sich selbst (run-task.mjs) und schicken keine Hook-Ereignisse hierher.
const path = require('node:path');
const fs = require('node:fs');
const { Notification, app } = require('electron');

// Feste Texte; nur der Tab-Name kommt von außen (Ordnername) und wird gesäubert.
const TEXT = {
  fertig: 'Claude ist fertig.',
  wartet: 'Claude wartet auf dich (Freigabe oder Rückfrage).',
  fehler: 'Claude hat mit einem Fehler abgebrochen.',
};
const TAB_RE = /^t\d{1,6}$/;

// Steuerzeichen, unsichtbare Zeichen und Schreibrichtungs-Umschalter raus, kürzen.
function clean(s, max) {
  let t = String(s ?? '').replace(/[\u0000-\u001f\u007f-\u009f\u00ad\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g, ' ')
    .replace(/\s+/g, ' ').trim();
  const chars = [...t];
  if (chars.length > max) t = chars.slice(0, max - 1).join('').trimEnd() + '…';
  return t;
}

module.exports = function mitteilungen({ ipcMain, dataDir, getWin, send }) {
  const file = path.join(dataDir, 'mitteilungen.json');

  function load() {
    try {
      const p = JSON.parse(fs.readFileSync(file, 'utf8')) || {};
      return { mitteilungen: p.mitteilungen !== false, dock: p.dock !== false, ton: p.ton === true };
    } catch { return { mitteilungen: true, dock: true, ton: false }; }
  }
  let prefs = load();
  let count = 0;
  // Verweise halten, sonst räumt der Speicher die Mitteilung weg und ein Klick kommt nicht mehr an.
  const open = new Map(); // tab -> Set<Notification>

  const focused = () => { const w = getWin(); return !!w && !w.isDestroyed() && w.isFocused(); };
  const badge = () => { try { app.dock?.setBadge(prefs.dock && count > 0 ? String(count) : ''); } catch { /* egal */ } };

  function closeFor(tab) {
    for (const n of open.get(tab) || []) { try { n.close(); } catch { /* schon weg */ } }
    open.delete(tab);
  }

  ipcMain.on('notify:tab', (_e, msg) => {
    const { tab, kind, name } = msg || {};
    if (!TAB_RE.test(String(tab)) || !Object.hasOwn(TEXT, kind)) return;
    if (process.env.BF_SNAPSHOT || !prefs.mitteilungen || focused()) return;
    if (!Notification.isSupported()) return;
    const label = clean(name, 40);
    const n = new Notification({
      title: label ? `Bertfinity · ${label}` : 'Bertfinity',
      body: TEXT[kind],
      silent: !prefs.ton, // Ton: der normale macOS-Mitteilungston
    });
    n.on('click', () => {
      const w = getWin();
      if (!w || w.isDestroyed()) return;
      if (w.isMinimized()) w.restore();
      w.show();
      app.focus({ steal: true });
      send('notify:open', tab);
    });
    n.on('close', () => open.get(tab)?.delete(n));
    if (!open.has(tab)) open.set(tab, new Set());
    open.get(tab).add(n);
    n.show();
  });

  ipcMain.on('notify:badge', (_e, n) => {
    count = Number.isInteger(n) && n >= 0 && n < 1000 ? n : 0;
    badge();
  });

  // Tab angesehen oder geschlossen: seine Mitteilungen aus der Mitteilungszentrale nehmen.
  ipcMain.on('notify:seen', (_e, tab) => { if (TAB_RE.test(String(tab))) closeFor(tab); });

  function set(key, value) {
    if (!['mitteilungen', 'dock', 'ton'].includes(key)) return false;
    const next = { ...prefs, [key]: !!value };
    try {
      fs.mkdirSync(dataDir, { recursive: true });
      fs.writeFileSync(file, JSON.stringify(next, null, 2));
    } catch { return false; }
    prefs = next;
    badge();
    return true;
  }

  return { prefs: () => ({ ...prefs }), set };
};
