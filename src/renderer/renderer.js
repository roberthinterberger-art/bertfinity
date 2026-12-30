// Bertfinity – Oberfläche: Tabs mit Terminals, Agenten-Leiste, Projekt, Skills, Rat.
const $ = (sel) => document.querySelector(sel);

const TERM_OPTIONS = {
  fontFamily: '"SF Mono", Menlo, monospace',
  fontSize: 13,
  lineHeight: 1.15,
  cursorBlink: true,
  allowProposedApi: true,
  macOptionIsMeta: true,
  scrollback: 10000,
  theme: {
    background: '#0d0e10', foreground: '#e6e3dc', cursor: '#ffb347',
    selectionBackground: '#3a3528',
    black: '#1a1b1e', brightBlack: '#5b5d63',
    red: '#ff5f56', brightRed: '#ff7b73',
    green: '#3ddc84', brightGreen: '#6ff0a6',
    yellow: '#ffb347', brightYellow: '#ffd08a',
    blue: '#6aa6ff', brightBlue: '#94c0ff',
    magenta: '#c792ea', brightMagenta: '#dcb2ff',
    cyan: '#5fd7d7', brightCyan: '#8ff0f0',
    white: '#d0cdc6', brightWhite: '#ffffff',
  },
};

// ---------- Tabs ----------
// Jeder Tab: eigenes Terminal, eigene Shell, eigenes Projekt, eigener Agenten-Zustand.
const tabs = new Map();
let active = null;          // aktiver Tab
let currentProject = null;  // Projekt des aktiven Tabs (auch für work.js)
let tabCounter = 0;

const ptyToTab = new Map();
bf.pty.onData(({ id, data }) => {
  const tab = ptyToTab.get(id);
  if (!tab) return;
  tab.lastOutput = Date.now();
  tab.term.write(data);
});
bf.pty.onExit(({ id }) => {
  const tab = ptyToTab.get(id);
  ptyToTab.delete(id);
  if (!tab || tab.ptyId !== id || tab.closed) return;
  tab.ptyId = null;
  tab.claudeRunning = false;
  tab.codexRunning = false;
  resetAgents(tab);
  tab.term.write('\r\n\x1b[2m[Shell beendet – Taste drücken für neue Shell]\x1b[0m\r\n');
  const once = tab.term.onKey(() => { once.dispose(); startShell(tab, tab.project); });
});

// restore: { id, cwd, transcript } eines früheren Gesprächs, das in diesem Tab weiterlaufen soll.
// codex: { befehl, kunde, info } = in diesem Tab läuft Codex statt Claude (codex.js).
function createTab(project, restore, codex) {
  const key = `t${++tabCounter}`;
  const host = document.createElement('div');
  host.className = 'term-host';
  $('#terminal').append(host);

  const term = new Terminal(TERM_OPTIONS);
  const fit = new FitAddon.FitAddon();
  term.loadAddon(fit);
  term.loadAddon(new WebLinksAddon.WebLinksAddon((_e, url) => window.open(url)));
  term.loadAddon(new Unicode11Addon.Unicode11Addon());
  term.unicode.activeVersion = '11';
  term.open(host);

  const tab = {
    key, term, fit, host, project: null, ptyId: null, kunde: null, // kunde: null = nichts gewählt (Hook nimmt den Projektordner), '' = bewusst keiner
    running: new Map(), seenTypes: new Map(), claudeState: 'off',
    claudeRunning: false, lastOutput: 0, lastHook: 0,
  };
  // Kurze Tastensperre, wenn das Eingabefeld mitten im Tippen einer Rückfrage weicht.
  term.attachCustomKeyEventHandler(() => {
    if (!(Date.now() < (tab.keyGuard || 0))) return true;
    tab.keyGuard = Date.now() + 700;
    return false;
  });
  term.onData((d) => tab.ptyId && bf.pty.write(tab.ptyId, d));
  tabs.set(key, tab);

  const btn = document.createElement('div');
  btn.className = 'tab';
  btn.innerHTML = `<span class="light"></span><span class="tab-name"></span><button class="tab-kunde" hidden></button><button class="tab-hist" title="Frühere Gespräche" hidden>${HIST_ICON}</button><button class="tab-close" title="Tab schließen (⌘W)">✕</button>`;
  btn.onclick = () => activateTab(tab);
  // Kundenschild: öffnet die Kundenwahl links (dieselbe Auswahl wie „Kunde“).
  btn.querySelector('.tab-kunde').onclick = (e) => {
    e.stopPropagation();
    if (tab !== active) activateTab(tab);
    try { kundeSel.showPicker(); } catch { kundeSel.focus(); }
  };
  btn.querySelector('.tab-close').onclick = (e) => { e.stopPropagation(); closeTab(tab); };
  btn.querySelector('.tab-hist').onclick = (e) => { e.stopPropagation(); toggleHistory(tab); };
  $('#tabs').insertBefore(btn, $('#newTab'));
  tab.btn = btn;

  activateTab(tab);
  if (codex) codexIn(tab, project, codex);
  else if (restore) resumeIn(tab, project, restore);
  else if (project) openProjectIn(tab, project);
  else startShell(tab);
  return tab;
}

// Codex im Tab starten (wie resumeIn, nur mit fremdem Befehl aus main/codex.js).
async function codexIn(tab, project, { befehl, kunde, info }) {
  tab.codex = info;
  tab.codexRunning = !!befehl;
  tab.codexAt = Date.now();
  tab.project = project || null;
  tab.treeOpen = new Set();
  tab.treeSel = null;
  tab.kunde = kunde ?? null;
  if (project) refreshAutoKunde(tab);
  if (tab === active) { currentProject = tab.project; renderKunde(); renderProjectPanel(); loadSkills(); }
  renderTabs();
  await startShell(tab, project, befehl);
  tab.codexAt = Date.now();
  if (tab.project && tab.project === project) watchFiles(tab);
}
// Codex zeichnet beim Arbeiten ständig; Statusmeldungen wie von Claude gibt es nicht.
const codexArbeitet = (tab) => !!tab.codexRunning && Date.now() - tab.lastOutput < 2500;

// ---------- Frühere Gespräche (Sprechblase mit Kreispfeil im Tab) ----------
// Zeigt die letzten Gespräche des Projektordners (Claude speichert sie ohnehin) und setzt
// eines mit `claude --resume` fort: im selben Tab, wenn dort gerade nichts läuft, sonst in
// einem neuen. Das Zeichen erscheint nur, wenn es frühere Gespräche gibt.
const HIST_ICON = '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round">'
  + '<path d="M3.2 2.5h9.6a1.7 1.7 0 0 1 1.7 1.7v5.6a1.7 1.7 0 0 1-1.7 1.7H7.4L4.4 14v-2.5H3.2a1.7 1.7 0 0 1-1.7-1.7V4.2a1.7 1.7 0 0 1 1.7-1.7z"/>'
  + '<path d="M10.3 6.9a2.3 2.3 0 1 1-.9-1.8"/><path d="M9.6 3.9l-.2 1.3 1.3.2"/></svg>';

const histPop = document.createElement('div');
histPop.className = 'popover hist-pop';
histPop.hidden = true;
document.body.append(histPop);
histPop.addEventListener('click', (e) => e.stopPropagation());
document.addEventListener('click', () => closeHistory());
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && histTab) closeHistory(); });
let histTab = null;

async function refreshHistory(tab) {
  const dir = tab.project;
  let n = 0;
  if (dir) {
    try { n = (await bf.history(dir)).filter((h) => h.id !== tab.sessionId).length; } catch { n = 0; }
  }
  if (tab.closed || tab.project !== dir) return;
  if (n !== tab.histCount) { tab.histCount = n; renderTabs(); }
}

function closeHistory() { histTab = null; histPop.hidden = true; }

function histWhen(ms) {
  const d = new Date(ms);
  const time = d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(new Date()) - day(d)) / 86_400_000);
  if (diff === 0) return `Heute ${time}`;
  if (diff === 1) return `Gestern ${time}`;
  return `${d.toLocaleDateString('de-DE', { day: 'numeric', month: 'short' })} ${time}`;
}

async function toggleHistory(tab) {
  if (histTab === tab) { closeHistory(); return; }
  if (tab !== active) activateTab(tab);
  histTab = tab;
  const r = tab.btn.querySelector('.tab-hist').getBoundingClientRect();
  histPop.style.left = `${Math.max(8, Math.min(r.left - 12, window.innerWidth - 348))}px`;
  histPop.style.top = `${r.bottom + 6}px`;
  histPop.innerHTML = '<div class="pop-head">Frühere Gespräche</div><div class="pop-empty">Einen Moment …</div>';
  histPop.hidden = false;
  let list = [];
  try { list = await bf.history(tab.project); } catch { list = []; }
  if (histTab !== tab) return;
  histPop.innerHTML = '';
  const head = document.createElement('div');
  head.className = 'pop-head';
  head.textContent = `Frühere Gespräche in „${tabLabel(tab)}“`;
  histPop.append(head);
  if (!list.length) {
    const p = document.createElement('div');
    p.className = 'pop-empty';
    p.textContent = 'Hier gibt es noch keine früheren Gespräche.';
    histPop.append(p);
    return;
  }
  for (const h of list) {
    const open = [...tabs.values()].find((t) => t.sessionId === h.id && t.claudeRunning);
    const row = document.createElement('button');
    row.className = 'pop-mail hist-row' + (open ? ' open' : '');
    row.title = h.first;
    row.innerHTML = '<span class="pm-title"></span><span class="pm-date"></span>';
    row.querySelector('.pm-title').textContent = h.title;
    row.querySelector('.pm-date').textContent = histWhen(h.time)
      + (open ? (open === tab ? ' · läuft hier' : ` · offen in „${tabLabel(open)}“`) : '');
    row.onclick = () => { closeHistory(); resumeFromHistory(tab, h, open); };
    histPop.append(row);
  }
}

function resumeFromHistory(tab, h, open) {
  if (open) { activateTab(open); return; }
  const r = { id: h.id, cwd: h.cwd || tab.project, transcript: h.transcript };
  // Läuft im Tab schon ein Gespräch mit Inhalt (oder arbeitet Claude), nichts davon wegnehmen.
  const inUse = tab.codexRunning || tab.claudeState !== 'off' || tab.running.size > 0 || (tab.claudeRunning && tab.prompted);
  if (inUse) createTab(tab.project, r);
  else resumeIn(tab, tab.project, r);
}

// ---------- Tabs und Gespräche über einen Neustart retten ----------
// Gemerkt wird je Tab: Projektordner und das letzte Gespräch, in dem schon etwas steht
// (Sitzungs-ID, Ordner, Verlaufsdatei). Beim Start öffnet Bertfinity die Tabs wieder und
// setzt die Gespräche mit `claude --resume` fort. Den Verlauf selbst speichert Claude ohnehin.
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
let restoring = true; // bis die gemerkten Tabs wieder offen sind, nichts überschreiben

function saveTabs() {
  if (restoring) return;
  const list = [...tabs.values()].filter((t) => !t.game).map((t) => ({
    project: t.project || null,
    resume: t.resume || null,
    codex: t.codex ? { ...t.codex, laeuft: !!t.codexRunning } : undefined,
    active: t === active || undefined,
  })).filter((t) => t.project || t.resume || t.codex);
  try { localStorage.setItem('bf.tabs', JSON.stringify(list)); } catch { /* egal */ }
}

async function restoreTabs() {
  let list = [];
  try { list = JSON.parse(localStorage.getItem('bf.tabs') || '[]'); } catch { /* kaputt: neu anfangen */ }
  if (!Array.isArray(list)) list = [];
  let activeTab = null;
  // Codex-Gespräche gleichzeitig nachschlagen, höchstens 8 s: Codex darf den Start nicht aufhalten.
  const codexInfo = (c) => (c && typeof c.name === 'string' ? {
    name: c.name, from: UUID.test(c.from || '') ? c.from : null,
    transcript: typeof c.transcript === 'string' ? c.transcript : null, cwd: typeof c.cwd === 'string' ? c.cwd : null,
  } : null);
  const codexWeiter = list.map((t) => (codexInfo(t?.codex) && t.codex.laeuft !== false
    ? Promise.race([bf.codex.weiter(t.codex.name).catch(() => ({ fehler: true })), sleep(8000).then(() => ({ fehler: true }))]) : null));
  for (const [i, t] of list.slice(0, 12).entries()) {
    const project = typeof t?.project === 'string' && await bf.fs.isDir(t.project) ? t.project : null;
    let resume = null;
    const r = t?.resume;
    if (r && UUID.test(r.id || '') && typeof r.transcript === 'string'
        && (await bf.fs.existing([r.transcript])).length) resume = r;
    // Codex-Tab: Gespräch mit Codex fortsetzen. War Codex beendet oder nicht zu fragen, bleibt der Tab mit der Shell
    // offen, damit „Zurück zu Claude“ noch geht. Nur wenn es das Gespräch nicht mehr gibt, fällt er weg.
    const info = codexInfo(t?.codex);
    if (info) {
      const w = await codexWeiter[i];
      if (w && !w.befehl && !w.fehler) continue;
      const tab = createTab(project, null, { befehl: w?.befehl, kunde: project ? await bf.kunden.forProject(project).catch(() => null) : null, info });
      if (w?.fehler) setNote(tab, 'warn', 'Codex hat beim Start nicht geantwortet. Das Gespräch ist nicht verloren: „codex resume“ im Terminal setzt es fort.');
      if (t.active) activeTab = tab;
      continue;
    }
    if (!project && !resume) continue;
    const tab = createTab(project, resume);
    if (t.active) activeTab = tab;
  }
  if (!tabs.size) createTab();
  if (activeTab) activateTab(activeTab);
  restoring = false;
  saveTabs();
}

// Früheres Gespräch im Tab fortsetzen (wie openProjectIn, nur mit --resume).
async function resumeIn(tab, project, r) {
  tab.project = project || null;
  tab.treeOpen = new Set();
  tab.treeSel = null;
  tab.resume = r;
  if (project) {
    addRecent(project);
    try { tab.kunde = (await bf.kunden.forProject(project)) ?? null; } catch { tab.kunde = null; }
    tab.autoCwd = null;
    refreshAutoKunde(tab);
  }
  if (tab === active) { currentProject = tab.project; renderKunde(); renderProjectPanel(); loadSkills(); }
  renderTabs();
  refreshHistory(tab);
  // Früherer Ordner nur, wenn er im Projekt liegt (sonst nimmt main ihn nicht für die Dateiliste an).
  const inProject = !project || r.cwd === project || r.cwd?.startsWith(project + '/');
  const cwd = r.cwd && inProject && await bf.fs.isDir(r.cwd) ? r.cwd : project;
  await startShell(tab, cwd, `${await bf.claudeCmd()} --resume ${r.id}`);
  if (tab.project === project) watchFiles(tab);
}

function tabLabel(tab) {
  if (tab.game) return '🥚 Easter Egg';
  const name = tab.project ? tab.project.split('/').pop() : 'Terminal';
  return tab.codex ? `${name} · Codex` : name;
}

function renderTabs() {
  renderHandoff();
  if (typeof renderCodex === 'function') renderCodex(); // codex.js
  for (const tab of tabs.values()) {
    tab.btn.querySelector('.tab-name').textContent = tabLabel(tab);
    tab.btn.querySelector('.tab-hist').hidden = !(tab.project && tab.histCount > 0 && !tab.game);
    tab.btn.title = tab.project || tabLabel(tab);
    tab.btn.classList.toggle('on', tab === active);
    const busy = tab.claudeState !== 'off' || tab.running.size > 0;
    tab.btn.classList.toggle('busy', busy);
    tab.btn.classList.toggle('waiting', tab.claudeState === 'waiting' || !!tab.asking);
    tab.btn.classList.toggle('failed', !!tab.failed && !busy);
    renderTabKunde(tab);
  }
  $('#noTabs').hidden = tabs.size > 0;
  saveTabs();
}

function activateTab(tab) {
  active = tab;
  currentProject = tab.project;
  if (document.hasFocus()) markSeen(tab);
  renderKunde();
  renderNote();
  window.renderFortschritt?.(); // fortschritt.js
  for (const t of tabs.values()) t.host.hidden = t !== tab;
  for (const t of tabs.values()) t.game?.setActive(t === tab); // Spiel-Tab (spiel.js) pausiert im Hintergrund
  requestAnimationFrame(() => {
    tab.fit.fit();
    if (tab.ptyId) bf.pty.resize(tab.ptyId, tab.term.cols, tab.term.rows);
    composer.update();
    focusTerminal();
  });
  renderProjectPanel();
  rebuildDynamicChips();
  refreshLights();
  renderTabs();
  loadSkills();
}

function closeTab(tab, force) {
  if (!tab) return;
  const busy = tab.claudeState !== 'off' || tab.running.size > 0 || codexArbeitet(tab);
  if (busy && !force) {
    confirmBox(`In „${tabLabel(tab)}“ arbeitet ${tab.codexRunning ? 'Codex' : 'Claude'} gerade. Tab trotzdem schließen?`, 'Schließen', () => closeTab(tab, true));
    return;
  }
  tab.closed = true;
  watchFiles(tab); // Ordner nicht mehr beobachten
  if (histTab === tab) closeHistory();
  if (tab.ptyId) { ptyToTab.delete(tab.ptyId); bf.pty.kill(tab.ptyId); }
  tab.term.dispose();
  tab.host.remove();
  tab.btn.remove();
  tabs.delete(tab.key);
  if (tab.unseen) sendBadge();
  bf.notify.seen(tab.key);
  if (!tabs.size) { showNoTabs(); return; }
  if (active === tab) activateTab([...tabs.values()].at(-1));
  else renderTabs();
}

// Alle Tabs zu: leere Fläche mit „Neuer Tab“, Leisten ohne Tab.
function showNoTabs() {
  active = null;
  currentProject = null;
  renderKunde();
  renderNote();
  renderProjectPanel();
  rebuildDynamicChips();
  refreshLights();
  renderTabs();
  loadSkills();
}
$('#noTabsNew').onclick = () => createTab();

function cycleTab(dir) {
  const list = [...tabs.values()];
  if (!list.length) return;
  const i = list.indexOf(active);
  activateTab(list[(i + dir + list.length) % list.length]);
}

$('#newTab').onclick = () => createTab();
bf.onMenu((cmd) => {
  if (cmd === 'new-tab') createTab();
  if (cmd === 'close-tab') closeTab(active);
  if (cmd === 'next-tab') cycleTab(1);
  if (cmd === 'prev-tab') cycleTab(-1);
  if (cmd === 'request-quit') requestQuit();
  if (cmd.startsWith('tab-')) { const t = [...tabs.values()][Number(cmd.slice(4)) - 1]; if (t) activateTab(t); }
});

function requestQuit() {
  const busy = [...tabs.values()].filter((t) => t.claudeState !== 'off' || t.running.size > 0 || codexArbeitet(t));
  if (!busy.length) { bf.quit(); return; }
  confirmBox(`${busy.every((t) => t.codexRunning) ? 'Codex' : 'Claude'} arbeitet noch in ${busy.length === 1 ? `„${tabLabel(busy[0])}“` : `${busy.length} Tabs`}. Bertfinity trotzdem beenden?`, 'Beenden', () => bf.quit());
}

// Starts laufen nacheinander: Ein zweiter Aufruf wartet, bis der erste fertig ist, sonst
// bekäme ein Tab zwei Shells (z. B. createTab() und gleich danach ensureClaude()).
async function startShell(tab, cwd, command) {
  if (tab.game) return; // Spiel-Tab: keine Shell
  while (tab.starting) await tab.starting.catch(() => {});
  const run = startShellNow(tab, cwd, command);
  tab.starting = run;
  try { await run; } finally { if (tab.starting === run) tab.starting = null; }
}

async function startShellNow(tab, cwd, command) {
  if (tab.ptyId) {
    // Alte Shell sofort abkoppeln, damit ihre letzte Ausgabe nicht im neuen Terminal landet.
    ptyToTab.delete(tab.ptyId);
    bf.pty.kill(tab.ptyId);
    tab.ptyId = null;
  }
  tab.claudeRunning = false;
  resetAgents(tab);
  tab.term.reset();
  tab.fit.fit();
  await reportKunde(tab); // vor dem Start, damit der Hook den Kunden schon kennt
  tab.ptyId = await bf.pty.create({ cols: tab.term.cols, rows: tab.term.rows, cwd, tab: tab.key });
  ptyToTab.set(tab.ptyId, tab);
  if (command) { bf.pty.write(tab.ptyId, command + '\r'); tab.claudeLaunchedAt = Date.now(); } // Befehl ist immer claude …
  if (tab === active) tab.term.focus();
}

new ResizeObserver(() => {
  if (!active) return;
  active.fit.fit();
  if (active.ptyId) bf.pty.resize(active.ptyId, active.term.cols, active.term.rows);
}).observe($('#terminal'));

// Text so ins Terminal geben, als hätte man ihn eingefügt. Steuerzeichen (z. B. aus
// präparierten Dateinamen) werden entfernt; xterm setzt Einfüge-Klammern nur, wenn
// das Programm sie versteht (Claude ja, bash 3.2 nicht).
function paste(text, direct) {
  if (!active?.ptyId) return;
  if (!direct && composer.visible()) { composer.insert(String(text).replace(/[\x00-\x1f\x7f-\x9f]/g, ' ')); return; }
  active.term.paste(String(text).replace(/[\x00-\x1f\x7f-\x9f]/g, ' '));
  active.term.focus();
}

// Pfad für Claude: @pfad, bei Leerzeichen in Anführungszeichen.
function pathRef(p) {
  return /\s/.test(p) ? `@"${p.replace(/"/g, '')}"` : `@${p}`;
}

// Sorgt dafür, dass im Tab Claude läuft. true, wenn Claude bereit ist. Startet Claude nicht
// rechtzeitig (Rückfrage im Terminal, Anmeldung fehlt, Statusmeldungen aus), wird nichts
// eingefügt – sonst landete der Text in der Shell –, und über dem Terminal steht ein Hinweis.
async function ensureClaude(tab) {
  if (tab.starting) await tab.starting.catch(() => {}); // Shell startet gerade noch
  if (tab.claudeRunning) return true;
  if (tab.codexRunning) {
    setNote(tab, 'quiet', 'In diesem Tab läuft Codex. Dieser Knopf ist für Claude. „Zurück zu Claude“ unten links gibt die Arbeit wieder an Claude.');
    return false;
  }
  // Ohne Statusmeldungen weiß Bertfinity nie, ob Claude läuft: nichts schreiben, nichts einfügen.
  if (hookDown) {
    setNote(tab, 'warn', `${HOOK_DOWN} Darum weiß Bertfinity nicht, ob Claude im Tab läuft, und hat nichts eingefügt.`);
    return false;
  }
  if (!tab.ptyId) await startShell(tab, tab.project);
  if (tab.closed || !tab.ptyId) return false;
  // Den Startbefehl nur schicken, wenn nicht gerade schon einer unterwegs ist (Projekt öffnen,
  // Neustart) und wirklich die Shell vorn ist – sonst landete „claude“ in Claudes Eingabe
  // oder beantwortete die Vertrauensfrage. Andernfalls nur auf den Start warten.
  const recent = Date.now() - (tab.claudeLaunchedAt || 0) < 20000;
  let atShell = false;
  // Frisch geöffnete Shell: Startdateien laufen evtl. noch kurz vorn, bis zu 3 s warten.
  for (const t0 = Date.now(); !recent && !tab.closed && tab.ptyId && Date.now() - t0 < 3000; await sleep(150)) {
    try { atShell = await bf.pty.atShell(tab.ptyId); } catch { atShell = false; }
    if (atShell) break;
  }
  if (tab.closed || !tab.ptyId) return false;
  if (tab.claudeRunning) return true;
  if (!recent && atShell) {
    bf.pty.write(tab.ptyId, (await bf.claudeCmd()) + '\r');
    tab.claudeLaunchedAt = Date.now();
  }
  const ok = await new Promise((resolve) => {
    const t0 = Date.now();
    const iv = setInterval(() => {
      if (tab.closed) { clearInterval(iv); resolve(false); }
      else if (tab.claudeRunning) { clearInterval(iv); setTimeout(() => resolve(true), 600); }
      else if (Date.now() - t0 > 15000) { clearInterval(iv); resolve(false); }
    }, 150);
  });
  if (!ok && !tab.closed) {
    setNote(tab, 'warn', hookDown
      ? `${HOOK_DOWN} Darum weiß Bertfinity nicht, ob Claude im Tab läuft, und hat nichts eingefügt.`
      : 'Claude ist in diesem Tab nicht rechtzeitig gestartet, darum wurde nichts eingefügt. Schau ins Terminal: Vielleicht wartet dort eine Frage (zum Beispiel, ob du dem Ordner vertraust) oder die Anmeldung fehlt (dann /login). Danach bitte noch einmal klicken.',
      { start: true });
  }
  return ok;
}

// Sorgt dafür, dass im aktiven Tab Claude läuft, und fügt dann Text ein. true, wenn eingefügt.
async function pasteToClaude(text, direct) {
  if (!active || active.game) createTab(); // kein Tab offen oder Spiel-Tab: Claude in einem neuen Tab
  const tab = active;
  if (!tab) return false;
  if (!await ensureClaude(tab)) return false;
  if (tab !== active) return false;
  paste(text, direct);
  return true;
}

// ---------- Hinweise über dem Terminal ----------
// Je Tab höchstens ein Hinweis (tab.note = { kind, text }); kind: err (rot), warn, quiet (leise).
// Dazu ein allgemeiner (globalNote), z. B. wenn die Statusmeldungen ausfallen. Nur Text, nie HTML.
let globalNote = null;
let hookDown = false;
const HOOK_DOWN = 'Bertfinity bekommt gerade keine Statusmeldungen von Claude. Das Terminal läuft normal, aber Lämpchen, Ausgabefeld und Mitteilungen bleiben still. Ein Neustart von Bertfinity hilft meistens.';
// extra: { codex: true } = mit Knopf „Mit Codex weitermachen“; { start: true } = Claude startete nicht; { composer: true } = Hinweis aus composer.js.
function setNote(tab, kind, text, extra) {
  if (!tab) return;
  tab.note = text ? { ...extra, kind, text } : null;
  if (tab === active) renderNote();
}
function renderNote() {
  const n = active?.note || globalNote;
  const box = $('#tabNote');
  box.hidden = !n;
  if (!n) return;
  box.dataset.kind = n.kind;
  $('#tabNoteText').textContent = n.text;
  $('#tabNoteCodex').hidden = !n.codex;
}
$('#tabNoteClose').onclick = () => {
  if (active?.note) setNote(active, null);
  else { globalNote = null; renderNote(); }
  focusTerminal();
};
function showHookDown() {
  if (hookDown) return;
  hookDown = true;
  globalNote = { kind: 'warn', text: HOOK_DOWN };
  renderNote();
}
bf.onHookDown(showHookDown);

// Claude-Fehler (StopFailure, Feld „error“ laut Claude-Code-Doku) auf Deutsch, mit Ausweg.
// Unbekannte Arten bekommen den allgemeinen Satz.
const FEHLER = {
  authentication_failed: 'Claude hat abgebrochen: Die Anmeldung ist abgelaufen oder ungültig. Gib hier /login ein, melde dich neu an und schick die Nachricht dann noch einmal.',
  oauth_org_not_allowed: 'Claude hat abgebrochen: Mit dieser Anmeldung darf Claude Code hier nicht arbeiten. Gib /login ein und melde dich mit dem richtigen Konto an.',
  rate_limit: 'Claude hat abgebrochen: Das Nutzungslimit ist erreicht. Wann es weitergeht, steht im Terminal (und rechts oben bei den Balken). Danach die Nachricht noch einmal schicken.',
  server_error: 'Claude hat abgebrochen: Die Server von Claude sind gerade überlastet oder gestört. Warte ein paar Minuten und schick die Nachricht noch einmal.',
  billing_error: 'Claude hat abgebrochen: Mit der Abrechnung deines Claude-Kontos stimmt etwas nicht. Schau auf claude.ai in den Einstellungen nach.',
  account_on_hold: 'Claude hat abgebrochen: Dein Claude-Konto ist gerade gesperrt. Schau auf claude.ai in den Einstellungen nach.',
  max_output_tokens: 'Claude hat abgebrochen: Die Antwort wurde zu lang. Bitte Claude, in kleineren Schritten weiterzumachen.',
};
const FEHLER_SONST = 'Claude hat mit einem Fehler abgebrochen. Schick die Nachricht noch einmal. Hilft das nicht, steht der genaue Fehler im Terminal.';

// ---------- Mitteilungen (macOS) und Zahl am Dock ----------
// Nur wenn das Fenster nicht vorn liegt. Je Tab und Art (fertig, wartet, fehler) höchstens eine
// Mitteilung, bis der Tab angesehen wurde. Die Zahl am Dock zählt ungesehene Tabs.
function sendBadge() { bf.notify.badge([...tabs.values()].filter((t) => t.unseen).length); }
function notifyTab(tab, kind) {
  if (tab.game || tab.closed || document.hasFocus()) return;
  tab.notified ||= new Set();
  if (!tab.unseen) { tab.unseen = true; sendBadge(); }
  if (tab.notified.has(kind)) return;
  tab.notified.add(kind);
  bf.notify.tab(tab.key, kind, tabLabel(tab));
}
function markSeen(tab) {
  if (!tab || (!tab.unseen && !tab.notified?.size)) return;
  tab.unseen = false;
  tab.notified?.clear();
  sendBadge();
  bf.notify.seen(tab.key);
}
window.addEventListener('focus', () => markSeen(active));
bf.notify.onOpen((key) => { const t = tabs.get(key); if (t) { activateTab(t); markSeen(t); } });
function focusTerminal() { if (composer.visible()) composer.focus(); else active?.term.focus(); }

// ---------- Agenten-Leiste ----------
const prettify = (type) => window.BF_LABELS[type]
  || type.replace(/^bertfinity:/, '').replace(/^[\w-]+:/, '').replace(/^seo-/, '').replace(/^\w/, (c) => c.toUpperCase());

function chipFor(type) {
  const fixed = window.BF_AGENTS.find((a) => a.match.some((re) => re.test(type)));
  return fixed ? fixed.id : `dyn:${type}`;
}

function ensureChip(id, label, dynamic, agent) {
  let chip = document.querySelector(`.agent[data-id="${CSS.escape(id)}"]`);
  if (chip) return chip;
  chip = document.createElement('button');
  chip.className = 'agent' + (dynamic ? ' dynamic' : '');
  chip.dataset.id = id;
  chip.innerHTML = window.avatarFor(id, agent)
    + '<span class="agent-label"><span class="light"></span><span class="name"></span></span><span class="badge" hidden></span>';
  chip.querySelector('.name').textContent = label;
  // Versatz, damit nicht alle Figuren im Gleichtakt atmen und blinzeln.
  chip.style.setProperty('--av-delay', `${-(Math.random() * 4).toFixed(2)}s`);
  chip.onclick = (e) => { e.stopPropagation(); togglePopover(chip); };
  $('#agents').append(chip);
  return chip;
}

function renderAgents() {
  const box = $('#agents');
  box.innerHTML = '';
  ensureChip('claude', 'Claude').classList.add('main');
  box.append(Object.assign(document.createElement('span'), { className: 'divider' }));
  for (const a of window.BF_AGENTS) {
    const chip = ensureChip(a.id, a.label, false, a);
    if (a.custom) chip.classList.add('custom');
    if (a.color) chip.style.setProperty('--agent-color', `var(--c-${a.color})`);
  }
}
renderAgents();

// Agentenliste vom Hauptprozess holen (ausgeblendete weg, eigene dazu) und neu zeichnen.
async function loadAgents() {
  window.applyAgentState(await bf.agents.list());
  // Bisher dynamisch einsortierte Typen dem neuen Schild zuordnen (z. B. frisch angelegter Agent).
  for (const tab of tabs.values()) {
    const next = new Map();
    for (const types of tab.seenTypes.values()) {
      for (const t of types) {
        const id = chipFor(t);
        if (!next.has(id)) next.set(id, new Set());
        next.get(id).add(t);
      }
    }
    tab.seenTypes = next;
  }
  closePopover();
  renderAgents();
  rebuildDynamicChips();
  refreshLights();
}
// Eigene Agenten haben sich im Hauptprozess geändert (z. B. ein Kollege im geteilten Ordner).
let agentsReload = 0;
bf.agents.onChanged(() => {
  clearTimeout(agentsReload);
  agentsReload = setTimeout(() => { loadAgents().catch(() => {}); if (typeof loadWork === 'function') loadWork().catch?.(() => {}); }, 400);
});

// Dynamische Schilder gehören zum Tab und wechseln mit ihm.
function rebuildDynamicChips() {
  document.querySelectorAll('.agent.dynamic').forEach((c) => c.remove());
  if (!active) return;
  for (const [id, types] of active.seenTypes) {
    if (id.startsWith('dyn:')) ensureChip(id, prettify([...types][0]), true);
  }
  if (typeof refreshMailBadges === 'function') refreshMailBadges();
}

function refreshLights() {
  if (!active) return;
  const counts = new Map();
  for (const type of active.running.values()) {
    const id = chipFor(type);
    counts.set(id, (counts.get(id) || 0) + 1);
  }
  for (const chip of document.querySelectorAll('.agent')) {
    const id = chip.dataset.id;
    if (id === 'claude') {
      const st = active.claudeState;
      chip.classList.toggle('active', st === 'active');
      chip.classList.toggle('waiting', st === 'waiting');
      chip.title = { off: 'Claude wartet auf dich', active: 'Claude arbeitet', waiting: 'Claude braucht deine Freigabe' }[st];
      continue;
    }
    const n = counts.get(id) || 0;
    chip.classList.toggle('active', n > 0);
    const badge = chip.querySelector('.badge');
    badge.hidden = n < 2;
    badge.textContent = `×${n}`;
  }
  if (openPopover) renderPopover(openPopover);
}

// ---------- Nutzungslimit: zwei kleine Balken über den Skills ----------
// Die Werte liefert Claude Code über die Statuszeile (statusline.mjs im Plugin),
// sobald in einem Tab eine Antwort kam. Der letzte Stand bleibt über Neustarts erhalten.
let usage = null;
try { usage = JSON.parse(localStorage.getItem('bf.usage')); } catch { /* nichts gespeichert */ }

function renderUsage() {
  const box = $('#usage');
  if (!usage) { box.hidden = true; return; }
  const now = Date.now() / 1000;
  const time = (s) => new Date(s * 1000).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  const day = (s) => new Date(s * 1000).toLocaleDateString('de-DE', { weekday: 'long' });
  const kurz = (s) => new Date(s * 1000).toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'numeric' });
  const datum = (s) => new Date(s * 1000).toLocaleDateString('de-DE', { day: 'numeric', month: 'numeric', year: 'numeric' });
  // [Zeile, Werte, Name, Hinweistext, Kurztext beim Darüberfahren]
  const rows = [
    ['#usage5h', usage.five_hour, 'Aktuelle Sitzung', (r) => `Wird um ${time(r)} Uhr zurückgesetzt`, (r) => `neu ab ${time(r)} Uhr`],
    ['#usage7d', usage.seven_day, 'Diese Woche', (r) => `Zurücksetzung am ${day(r)}, ${datum(r)}, ${time(r)} Uhr`, (r) => `neu ab ${kurz(r)}, ${time(r)}`],
  ];
  let any = false;
  for (const [sel, w, name, resetText, resetKurz] of rows) {
    const row = $(sel);
    row.hidden = !w;
    if (!w) continue;
    any = true;
    // Nur eine plausible Zeit in Sekunden anzeigen (sonst stünde „Invalid Date“ da).
    const zeitOk = Number.isFinite(w.resets_at) && w.resets_at > 0 && w.resets_at < 1e11;
    const reset = w.resets_at && w.resets_at <= now; // Fenster ist inzwischen abgelaufen
    const pct = reset ? 0 : Math.max(0, Math.min(100, Math.round(w.used)));
    row.querySelector('i').style.width = `${pct}%`;
    row.querySelector('.usage-pct').textContent = `${pct} %`;
    row.classList.toggle('high', pct >= 90);
    row.title = `${name}\n${pct} % verwendet` + (zeitOk && !reset ? `\n${resetText(w.resets_at)}` : '');
    // Beim Darüberfahren steht statt des Balkens, wann das Limit zurückgesetzt wird.
    const neu = zeitOk && !reset ? resetKurz(w.resets_at) : '';
    row.querySelector('.usage-reset').textContent = neu;
    row.classList.toggle('has-reset', !!neu);
  }
  box.hidden = !any;
}
renderUsage();
setInterval(renderUsage, 60_000);

bf.onHook((ev) => {
  if (ev.event === 'RateLimits') {
    usage = { five_hour: ev.five_hour, seven_day: ev.seven_day, t: ev.t };
    try { localStorage.setItem('bf.usage', JSON.stringify(usage)); } catch { /* egal */ }
    renderUsage();
    return;
  }
  const tab = tabs.get(ev.tab);
  if (!tab) return;
  tab.lastHook = Date.now();
  if (ev.session_id && ev.event !== 'SessionEnd' && ev.session_id !== tab.sessionId) {
    tab.sessionId = ev.session_id;
    tab.ctxSnooze = 0; // neues Gespräch: „Später“ gilt nicht mehr
    tab.prompted = ev.source === 'resume';
    refreshHistory(tab); // das bisherige Gespräch zählt jetzt zu den früheren
  }
  if (ev.event === 'UserPromptSubmit') tab.prompted = true;
  // Gespräch zum Wiederherstellen merken, sobald darin etwas steht (ein leeres ersetzt kein altes).
  if (tab.prompted && ev.event !== 'SessionEnd' && UUID.test(ev.session_id || '') && ev.transcript
      && !ev.agent_id && tab.resume?.id !== ev.session_id) {
    tab.resume = { id: ev.session_id, cwd: ev.cwd || tab.project || null, transcript: ev.transcript };
  }
  if (ev.transcript && ev.transcript !== tab.transcript) { tab.transcript = ev.transcript; tab.chat = null; }
  // Rückfragen und Plan-Freigaben stehen nur im Terminal: so lange das Ausgabefeld zurückstellen.
  if (ev.event === 'PreToolUse' && /^(AskUserQuestion|ExitPlanMode)$/.test(ev.tool_name)) { tab.asking = true; notifyTab(tab, 'wartet'); }
  else if (/^(PostToolUse|PostToolUseFailure|UserPromptSubmit|Stop|StopFailure|SessionEnd)$/.test(ev.event)) tab.asking = false;
  // Fehler-Hinweis gilt bis zur nächsten Nachricht oder einem neuen Start von Claude.
  if (/^(UserPromptSubmit|SessionStart)$/.test(ev.event)) {
    tab.failed = false;
    if (tab.note && !tab.note.composer) {
      // Claude startete zu langsam: Hinweis ersetzen, damit der Nutzer weiß, dass er jetzt klicken kann.
      if (ev.event === 'SessionStart' && tab.note.start) setNote(tab, 'quiet', 'Claude läuft jetzt in diesem Tab. Bitte noch einmal klicken.');
      else setNote(tab, null);
    }
  }
  // Kunde bei „Automatisch“: wie der Hook nach dem Ordner, in dem Claude gerade arbeitet.
  if (ev.cwd && !ev.agent_id && ev.cwd !== tab.autoCwd) {
    tab.autoCwd = ev.cwd;
    refreshAutoKunde(tab);
  }
  tab.handoff?.onEvent(ev);
  switch (ev.event) {
    case 'SessionStart':
      tab.claudeRunning = true; // Claude ist bereit, arbeitet aber noch nicht
      tab.codex = null; // hier lief vorher Codex
      tab.codexRunning = false;
      tab.claudeState = 'off';
      tab.composerSeen = false; // composer.js: Eingabezeile in diesem Gespräch schon erkannt?
      tab.lastStop = 0;
      setTimeout(() => measureCtx(tab), 500); // z. B. fortgesetztes langes Gespräch
      break;
    case 'UserPromptSubmit':
      tab.claudeRunning = true;
      tab.claudeState = 'active';
      break;
    case 'PermissionRequest':
      tab.claudeState = 'waiting';
      notifyTab(tab, 'wartet');
      break;
    case 'PreToolUse':
    case 'PostToolUse':
      tab.claudeState = 'active';
      break;
    case 'Notification':
      if (ev.notification_type === 'permission_prompt') tab.claudeState = 'waiting';
      if (ev.notification_type === 'idle_prompt') tab.claudeState = 'off';
      // Nur belegte Arten (Claude-Code-Doku), die auf den Nutzer warten; alle anderen ignorieren.
      if (/^(permission_prompt|elicitation_dialog|elicitation_url_dialog|agent_needs_input)$/.test(ev.notification_type || '')) notifyTab(tab, 'wartet');
      break;
    case 'Stop':
    case 'StopFailure':
      tab.claudeState = 'off';
      tab.lastStop = Date.now();
      setTimeout(() => measureCtx(tab), 500); // Claude schreibt die Antwort gerade noch in den Verlauf
      if (ev.event === 'StopFailure') {
        tab.failed = true;
        const err = typeof ev.error === 'string' && Object.hasOwn(FEHLER, ev.error) ? FEHLER[ev.error] : FEHLER_SONST;
        setNote(tab, 'err', err, ev.error === 'rate_limit' ? { codex: true } : undefined);
        notifyTab(tab, 'fehler');
      } else {
        notifyTab(tab, 'fertig');
      }
      break;
    case 'SessionEnd':
      tab.claudeRunning = false;
      tab.claudeState = 'off';
      tab.running.clear();
      break;
    case 'SubagentStart': {
      if (!ev.agent_id || !ev.agent_type) break;
      tab.running.set(ev.agent_id, ev.agent_type);
      const id = chipFor(ev.agent_type);
      if (!tab.seenTypes.has(id)) tab.seenTypes.set(id, new Set());
      tab.seenTypes.get(id).add(ev.agent_type);
      if (tab === active && id.startsWith('dyn:')) ensureChip(id, prettify(ev.agent_type), true);
      break;
    }
    case 'SubagentStop':
      tab.running.delete(ev.agent_id);
      break;
  }
  if (tab === active) refreshLights();
  renderTabs();
});

// Rückfall-Regel: Nach Esc schickt Claude kein Stop-Ereignis. Kommt länger weder
// Terminal-Ausgabe (der Arbeits-Spinner zeichnet ständig) noch ein Ereignis, ist Ruhe.
setInterval(() => {
  const now = Date.now();
  for (const tab of tabs.values()) {
    const quiet = now - Math.max(tab.lastOutput, tab.lastHook);
    let changed = false;
    if (tab.claudeState === 'active' && quiet > 20000) { tab.claudeState = 'off'; changed = true; }
    if (tab.running.size && quiet > 120000) { tab.running.clear(); changed = true; }
    if (changed) { if (tab === active) refreshLights(); renderTabs(); }
  }
}, 5000);

function resetAgents(tab) {
  tab.running.clear();
  tab.claudeState = 'off';
  for (const k of [...tab.seenTypes.keys()]) if (k.startsWith('dyn:')) tab.seenTypes.delete(k);
  if (tab === active) { rebuildDynamicChips(); refreshLights(); }
  renderTabs();
}

// Aufklappbare Team-Liste unter einem Schild
let openPopover = null;
const pop = document.createElement('div');
pop.className = 'popover';
pop.hidden = true;
document.body.append(pop);

function togglePopover(chip) {
  if (openPopover === chip) { closePopover(); return; }
  openPopover = chip;
  renderPopover(chip);
  const r = chip.getBoundingClientRect();
  pop.style.left = `${Math.max(8, Math.min(r.left, window.innerWidth - 348))}px`;
  pop.style.top = `${r.bottom + 6}px`;
  pop.hidden = false;
}
function closePopover() { openPopover = null; pop.hidden = true; }
pop.addEventListener('click', (e) => e.stopPropagation());
document.addEventListener('click', () => closePopover());

function renderPopover(chip) {
  const id = chip.dataset.id;
  const cfg = window.BF_AGENTS.find((a) => a.id === id);
  const running = [...(active?.running.values() || [])].filter((t) => chipFor(t) === id);
  const members = new Map((cfg?.team || []).map((m) => [m.type, m.label]));
  for (const t of active?.seenTypes.get(id) || []) if (!members.has(t)) members.set(t, prettify(t));
  pop.innerHTML = '';
  const head = document.createElement('div');
  head.className = 'pop-head';
  head.textContent = id === 'claude' ? (active ? `Claude · ${tabLabel(active)}` : 'Claude') : (cfg ? (cfg.team ? `${cfg.label}-Team` : cfg.label) : chip.querySelector('.name').textContent);
  pop.append(head);
  if (id === 'claude') {
    const p = document.createElement('div');
    p.className = 'pop-empty';
    p.textContent = chip.title;
    pop.append(p);
    if (typeof renderAgentWork === 'function') renderAgentWork(CLAUDE_CFG);
    return;
  }
  if (!members.size) {
    const p = document.createElement('div');
    p.className = 'pop-empty';
    p.textContent = running.length ? `${running.length} aktiv` : 'Gerade nicht im Einsatz';
    pop.append(p);
  }
  for (const [type, label] of members) {
    const n = running.filter((t) => t === type).length;
    const row = document.createElement('div');
    row.className = 'pop-row' + (n ? ' active' : '');
    row.innerHTML = '<span class="light"></span><span class="pop-name"></span><span class="pop-type"></span>';
    row.querySelector('.pop-name').textContent = label + (n > 1 ? ` ×${n}` : '');
    row.querySelector('.pop-type').textContent = type;
    pop.append(row);
  }
  if (cfg && typeof renderAgentWork === 'function') renderAgentWork(cfg);
  if (cfg?.custom && typeof openAgentForm === 'function') {
    const edit = document.createElement('button');
    edit.className = 'pop-add';
    edit.textContent = 'Agent bearbeiten …';
    edit.onclick = () => openAgentForm(cfg.id);
    pop.append(edit);
  }
}

// ---------- Projekt / Drop-Zone ----------
async function openProjectIn(tab, dir) {
  tab.project = dir;
  tab.treeOpen = new Set();
  tab.treeSel = null;
  addRecent(dir);
  // Kunde, der diesem Projektordner zugeordnet ist ('' = bewusst keiner, null = nichts gemerkt).
  try { tab.kunde = (await bf.kunden.forProject(dir)) ?? null; } catch { tab.kunde = null; }
  tab.autoCwd = null;
  refreshAutoKunde(tab);
  if (tab === active) renderKunde();
  if (tab === active) {
    currentProject = dir;
    renderProjectPanel();
    loadSkills();
  }
  renderTabs();
  refreshHistory(tab);
  await startShell(tab, dir, await bf.claudeCmd());
  if (tab.project === dir) watchFiles(tab); // erst jetzt kennt main den Ordner der Shell
}

// Ordner öffnen: im aktuellen Tab, wenn dort noch kein Projekt läuft, sonst in einem neuen.
function openProject(dir) {
  const same = [...tabs.values()].find((t) => t.project === dir && !t.codex);
  if (same) { activateTab(same); return; }
  if (active && !active.project && !active.game && !active.codex) openProjectIn(active, dir);
  else createTab(dir);
}

function renderProjectPanel() {
  const has = !!active?.project;
  $('#dropzone').classList.toggle('compact', has);
  $('#project').hidden = !has;
  if (!has) return;
  $('#projectName').textContent = active.project.split('/').pop();
  $('#projectName').title = active.project;
  renderTree($('#tree'), active.project, 0);
}

$('#projectClose').onclick = () => {
  const tab = active;
  tab.project = null;
  tab.codex = null;
  tab.codexRunning = false;
  watchFiles(tab);
  tab.resume = null; // Projekt bewusst geschlossen: das Gespräch nicht wiederherstellen
  tab.histCount = 0;
  if (histTab === tab) closeHistory();
  tab.kunde = null;
  tab.autoCwd = null;
  tab.kundeAuto = null;
  renderKunde();
  currentProject = null;
  renderProjectPanel();
  renderTabs();
  loadSkills();
  startShell(tab);
};

// ---------- Letzte Projekte (Schnellauswahl unter der Drop-Zone) ----------
const RECENT_MAX = 12;
const RECENT_CLEAR = '__leeren';
const recentSel = $('#recentSel');

function recentList() {
  try {
    const l = JSON.parse(localStorage.getItem('bf.recent') || '[]');
    return Array.isArray(l) ? l.filter((p) => typeof p === 'string') : [];
  } catch { return []; }
}
function setRecent(list) {
  try { localStorage.setItem('bf.recent', JSON.stringify(list.slice(0, RECENT_MAX))); } catch { /* egal */ }
  renderRecent();
}
function addRecent(dir) { setRecent([dir, ...recentList().filter((p) => p !== dir)]); }

function renderRecent() {
  const list = recentList();
  $('#recentPick').hidden = !list.length;
  const opt = (value, text, title) => { const o = document.createElement('option'); o.value = value; o.textContent = text; if (title) o.title = title; return o; };
  const name = (p) => p.split('/').pop() || p;
  // Gleiche Ordnernamen bekommen den übergeordneten Ordner dazu.
  const twice = new Set(list.map(name).filter((n, i, a) => a.indexOf(n) !== i));
  recentSel.replaceChildren(
    opt('', 'Letzte Projekte …'),
    ...list.map((p) => opt(p, twice.has(name(p)) ? `${name(p)} – ${p.split('/').slice(-2, -1)[0] || '/'}` : name(p), p)),
    opt(RECENT_CLEAR, 'Liste leeren'),
  );
  recentSel.value = '';
}

recentSel.onchange = async () => {
  const p = recentSel.value;
  recentSel.value = '';
  if (!p) return;
  if (p === RECENT_CLEAR) { setRecent([]); return; }
  if (!await bf.fs.isDir(p)) {
    setRecent(recentList().filter((x) => x !== p));
    noticeBox(`Den Ordner „${p.split('/').pop()}“ gibt es nicht mehr. Er wurde aus der Liste genommen.`);
    return;
  }
  openProject(p);
};

// ---------- Kunde je Tab ----------
// Jeder Tab hat einen Kunden, bewusst keinen ('') oder nichts gewählt (null: der Hook nimmt
// dann den Kunden des Ordners, in dem Claude startet). Der Hauptprozess schreibt das für den
// Hook (agentur/.tabs/<tab>.json); wählt der Nutzer selbst, merkt es sich der Projektordner.
let kundenCache = [];
const kundeSel = $('#kundeSel');
const MANAGE = '__verwalten';
const AUTO = '__auto';

function renderKunde() {
  const id = active?.kunde ?? null;
  kundeSel.innerHTML = '';
  const add = (value, label) => { const o = document.createElement('option'); o.value = value; o.textContent = label; kundeSel.append(o); return o; };
  // Nichts gewählt: „Automatisch“ (Kunde nach Ordner), „Kein Kunde“ bleibt bewusst wählbar.
  const auto = id === null && kundenCache.find((x) => x.id === active?.kundeAuto);
  if (id === null) add(AUTO, auto ? `Automatisch: ${auto.name}` : 'Automatisch').hidden = true;
  add('', 'Kein Kunde');
  for (const k of kundenCache) add(k.id, k.name);
  const sep = document.createElement('option');
  sep.disabled = true;
  sep.textContent = '──────────';
  kundeSel.append(sep);
  add(MANAGE, 'Kunden verwalten …');
  kundeSel.value = id === null ? AUTO : id;
  $('#kundePick').classList.toggle('set', !!id);
  kundeSel.disabled = !!active?.game; // im Spiel-Tab arbeitet niemand für einen Kunden
  const k = kundenCache.find((x) => x.id === id);
  kundeSel.title = k ? `Dieser Tab arbeitet für ${k.name}.` : id === null ? 'Automatisch: Claude nimmt den Kunden, der dem Ordner zugeordnet ist, sonst keinen.' : 'Bewusst kein Kunde';
}

// Kunde, den der Hook bei „Automatisch“ nähme: nach dem Ordner, in dem Claude arbeitet, sonst Projekt.
function refreshAutoKunde(tab) {
  const dir = tab.autoCwd || tab.project;
  if (!dir) { tab.kundeAuto = null; renderTabs(); return; }
  bf.kunden.forProject(dir).then((id) => {
    if ((tab.autoCwd || tab.project) !== dir || tab.closed) return;
    tab.kundeAuto = id || null;
    renderTabs();
    if (tab === active) renderKunde();
  }).catch(() => {});
}

// Kundenschild im Tab: gewählter Kunde, bei „Automatisch“ der erkannte (falls einer).
function renderTabKunde(tab) {
  const el = tab.btn.querySelector('.tab-kunde');
  const id = tab.kunde === null ? tab.kundeAuto : tab.kunde;
  const k = !tab.game && id && kundenCache.find((x) => x.id === id);
  el.hidden = !k;
  if (!k) return;
  const name = [...k.name];
  el.textContent = name.length > 16 ? `${name.slice(0, 15).join('').trimEnd()}…` : k.name;
  el.classList.toggle('auto', tab.kunde === null);
  el.title = tab.kunde === null
    ? `Kunde (automatisch nach Ordner): ${k.name}. Klicken, um ihn zu ändern.`
    : `Kunde dieses Tabs: ${k.name}. Klicken, um ihn zu ändern.`;
}

async function reportKunde(tab) {
  try { await bf.kunden.setTab(tab.key, tab.kunde ?? null); } catch (e) { console.warn('Bertfinity: Kunde nicht gemeldet:', e.message); }
}

// Kunde für einen Tab setzen; remember: auch für den Projektordner merken.
async function setTabKunde(tab, id, remember) {
  tab.kunde = id ?? null;
  if (tab === active) renderKunde();
  renderTabs();
  await reportKunde(tab);
  if (remember && tab.project && tab.kunde !== null) {
    try { await bf.kunden.setProject(tab.project, tab.kunde); } catch (e) { console.warn('Bertfinity: Zuordnung nicht gespeichert:', e.message); }
    for (const t of tabs.values()) refreshAutoKunde(t); // Zuordnung geändert: andere Tabs neu bestimmen
  }
}

// Kundenliste neu laden (nach Anlegen/Entfernen im Agentur-Wissen).
async function loadKunden() {
  try { kundenCache = await bf.kunden.list(); } catch { kundenCache = []; }
  for (const tab of tabs.values()) {
    if (tab.kunde && !kundenCache.some((k) => k.id === tab.kunde)) await setTabKunde(tab, null);
    refreshAutoKunde(tab);
  }
  renderKunde();
  renderTabs();
}

kundeSel.onchange = () => {
  if (kundeSel.value === MANAGE) {
    renderKunde();
    openWissen(active?.kunde ? `marke:${active.kunde}` : 'kunden');
    return;
  }
  if (active) setTabKunde(active, kundeSel.value, true);
};

// ---------- Spozfinder ----------
// Zeigen und Hochladen laufen über Spozfinder; Bertfinity kennt keine Server-Zugänge.
$('#projectReveal').onclick = () => { if (active?.project) bf.spoz.reveal(active.project); };
$('#projectUpload').onclick = async () => {
  if (!active?.project) return;
  if (!await bf.spoz.available()) return noticeBox('Zum Hochladen braucht es Spozfinder – dort liegen die Server-Zugänge.');
  const picked = await bf.spoz.pickUpload(active.project);
  if (!picked.length) return;
  const r = await bf.spoz.upload(picked);
  if (!r.ok) noticeBox('Spozfinder ließ sich nicht öffnen.');
};

// ---------- Dateiliste (Projektbaum) ----------
// Klick markiert eine Datei, Doppelklick oder Enter öffnet sie im Standardprogramm, die Leertaste
// zeigt sie in Quick Look (noch einmal: zu). An Claude geht sie nur über den Knopf rechts in der
// Zeile oder ⌘Enter. Bilder, PDFs und Gestaltungsdateien bekommen ein Vorschaubild, sobald die
// Zeile sichtbar wird (macht der Hauptprozess, dateien.js; hier kommt nur PNG als data:-Adresse an).
// Der Hauptprozess beobachtet den Projektordner. Neues bekommt einen vollen Punkt, Geändertes
// einen Ring, bis man die Datei markiert, öffnet, ansieht oder an Claude gibt (je Projekt, nur
// in dieser Sitzung; beim ersten Öffnen ist nichts neu).
const treeEl = $('#tree');
const treeSvg = (body, size = 16) => `<svg viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
const TREE_PAGE = '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4"/>';
const TREE_ICONS = {
  dir: treeSvg('<path d="M3 6.5h6l2 2h10V19H3z"/>'),
  image: treeSvg('<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="8.5" cy="10" r="1.5"/><path d="M21 16l-5-5-9 8"/>'),
  pdf: treeSvg(`${TREE_PAGE}<rect x="8" y="13" width="8" height="5" rx="1" fill="currentColor" fill-opacity=".5"/>`),
  text: treeSvg(`${TREE_PAGE}<path d="M9 12h6M9 15h6M9 18h4"/>`),
  design: treeSvg(`${TREE_PAGE}<rect x="8.5" y="11" width="7" height="7"/><path d="M8.5 11l7 7"/>`),
  video: treeSvg('<rect x="3" y="6" width="14" height="12" rx="2"/><path d="M17 10l4-2v8l-4-2"/>'),
  other: treeSvg(TREE_PAGE),
};
const GIVE_ICON = treeSvg('<path d="M4 5h16v11h-9l-5 4v-4H4z"/><path d="M9 10.5h6M12.5 8l2.5 2.5-2.5 2.5"/>', 14);
const TREE_KINDS = Object.entries({
  image: 'png jpg jpeg webp gif svg heic tif tiff',
  pdf: 'pdf',
  text: 'md txt json js css html csv',
  design: 'indd idml ai psd eps afdesign fig sketch',
  video: 'mp4 mov webm m4v',
}).flatMap(([kind, list]) => list.split(' ').map((e) => [e, kind]));
const KIND_OF = new Map(TREE_KINDS);
const fileKind = (name) => KIND_OF.get((name.match(/\.([^.]+)$/)?.[1] || '').toLowerCase()) || 'other';
const THUMB_KINDS = new Set(['image', 'pdf', 'design']);
const thumbCache = new Map();  // Pfad -> data-URL ('' = gibt keins)
const fileMarks = new Map();   // Projekt -> Map(Pfad -> 'new' | 'changed')
const knownPaths = new Set();  // in dieser Sitzung schon gelistet (dann ist eine Änderung kein „neu“)
const arriving = new Map();    // Pfad -> Zeit: Zeile leuchtet beim nächsten Zeichnen einmal auf
let treeFocus = null;          // Pfad der Zeile mit Fokus (übersteht Neuzeichnen)
let qlPath = null;             // gerade in Quick Look gezeigt
let refocusing = false;

const marksFor = (project) => {
  if (!fileMarks.has(project)) fileMarks.set(project, new Map());
  return fileMarks.get(project);
};
// Hat die Dateiliste schon ein Vorschaubild? (chatview.js: PDFs nur dann im Ausgabefeld)
function hasThumb(p) { return !!thumbCache.get(p); }

function watchFiles(tab) {
  const run = tab.project && !tab.closed ? bf.files.watch(tab.key, tab.project) : bf.files.unwatch(tab.key);
  run.catch(() => {});
}

// Vorschaubilder nur für sichtbare Zeilen (plus etwas Vorlauf) anfordern: nach dem Zeichnen,
// beim Scrollen und bei Größenänderung. Bewusst ohne IntersectionObserver, der in verdeckten
// Fenstern nicht meldet.
let thumbTimer = null;
function scheduleThumbs() {
  if (thumbTimer) return;
  thumbTimer = setTimeout(() => {
    thumbTimer = null;
    const box = treeEl.getBoundingClientRect();
    for (const li of treeEl.querySelectorAll('li.want-thumb')) {
      if (li.offsetParent === null) continue; // zugeklappt
      const r = li.getBoundingClientRect();
      if (r.bottom < box.top - 120 || r.top > box.bottom + 120) continue;
      li.classList.remove('want-thumb');
      loadThumb(li);
    }
  }, 60);
}
treeEl.addEventListener('scroll', scheduleThumbs, { passive: true });
new ResizeObserver(scheduleThumbs).observe(treeEl);

function showThumb(li, url) {
  const ti = li.querySelector('.ti');
  if (!ti || !/^data:image\/png;base64,/.test(url)) return;
  const img = document.createElement('img');
  img.alt = '';
  img.draggable = false;
  img.src = url;
  ti.querySelector('svg')?.remove();
  ti.prepend(img);
  li.classList.add('has-thumb');
}

// main antwortet { url } | { none } (gibt keins: merken) | { retry } (z. B. Warteschlange voll,
// Datei wird noch geschrieben, Projekt noch nicht angemeldet): später noch einmal, höchstens 6-mal.
async function loadThumb(li) {
  const p = li.dataset.path;
  const tab = active;
  if (!tab || !li.isConnected) return;
  if (thumbCache.has(p)) { if (thumbCache.get(p)) showThumb(li, thumbCache.get(p)); return; }
  let r = null;
  try { r = await bf.files.thumb(tab.key, p, 'list'); } catch { r = { retry: true }; }
  const url = typeof r?.url === 'string' ? r.url : '';
  if (!url && !r?.none) {
    const tries = Number(li.dataset.tries || 0) + 1;
    li.dataset.tries = tries;
    if (tries <= 6 && li.isConnected) { li.classList.add('want-thumb'); setTimeout(scheduleThumbs, 700 * tries); }
    return;
  }
  thumbCache.set(p, url);
  if (thumbCache.size > 3000) thumbCache.delete(thumbCache.keys().next().value);
  if (url && li.isConnected && li.dataset.path === p) showThumb(li, url);
}

function treeRow(tab, item, depth) {
  const li = document.createElement('li');
  li.className = item.dir ? 'dir' : 'file';
  li.dataset.path = item.path;
  li.style.setProperty('--depth', depth);
  li.tabIndex = 0;
  li.setAttribute('role', 'treeitem');
  const kind = item.dir ? 'dir' : fileKind(item.name);
  const tw = document.createElement('span');
  tw.className = 'tw';
  const ti = document.createElement('span');
  ti.className = 'ti';
  ti.innerHTML = TREE_ICONS[kind]; // feste Zeichen, kein Text von außen
  const tn = document.createElement('span');
  tn.className = 'tn';
  tn.textContent = item.name;
  li.append(tw, ti, tn);
  if (item.dir) {
    li.title = `${item.path}\nRechtsklick: in Spozfinder zeigen`;
    li.setAttribute('aria-expanded', 'false');
  } else {
    li.title = `${item.path}\nDoppelklick: öffnen\nLeertaste: Vorschau\nRechtsklick: in Spozfinder zeigen`;
    const give = document.createElement('button');
    give.type = 'button';
    give.className = 'give';
    give.tabIndex = -1;
    give.title = 'An Claude geben (fügt den Dateinamen ins Eingabefeld ein)';
    give.setAttribute('aria-label', 'An Claude geben');
    give.innerHTML = GIVE_ICON;
    li.append(give);
    const mark = marksFor(tab.project).get(item.path);
    if (mark) li.classList.add(mark === 'new' ? 'm-new' : 'm-changed');
    if (Date.now() - (arriving.get(item.path) || 0) < 3000) li.classList.add('arrive');
    arriving.delete(item.path);
    if (THUMB_KINDS.has(kind)) {
      if (thumbCache.get(item.path)) showThumb(li, thumbCache.get(item.path));
      else if (!thumbCache.has(item.path)) li.classList.add('want-thumb');
    }
  }
  if (tab.treeSel === item.path) li.classList.add('sel');
  return li;
}

async function renderTree(ul, dir, depth) {
  const tab = active;
  if (!tab) return;
  const token = (ul.dataset.token = String(Math.random()));
  const items = await bf.fs.list(dir);
  if (ul.dataset.token !== token || active !== tab || !ul.isConnected) return; // inzwischen neu angefordert
  ul.dataset.dir = dir;
  ul.dataset.depth = depth;
  ul.replaceChildren();
  tab.treeOpen ||= new Set();
  const opening = [];
  for (const item of items) {
    knownPaths.add(item.path);
    const li = treeRow(tab, item, depth);
    ul.append(li);
    if (item.dir && depth < 4) {
      const sub = document.createElement('ul');
      sub.hidden = true;
      sub.setAttribute('role', 'group');
      ul.append(sub);
      if (tab.treeOpen.has(item.path)) opening.push(setDirOpen(li, true));
    }
  }
  // Fokus ging beim Neuzeichnen verloren: zurück auf dieselbe Datei.
  if (treeFocus && (!document.activeElement || document.activeElement === document.body)) {
    const li = [...ul.children].find((l) => l.dataset.path === treeFocus);
    refocusing = true; // nur Fokus zurück, kein neues Markieren (sonst wäre „geändert“ gleich weg)
    try { li?.focus({ preventScroll: true }); } finally { refocusing = false; }
  }
  scheduleThumbs();
  await Promise.all(opening);
  refreshDirDots();
}

async function setDirOpen(li, open) {
  const sub = li.nextElementSibling;
  if (!li.classList.contains('dir') || sub?.tagName !== 'UL') return;
  const tab = active;
  const p = li.dataset.path;
  if (open) tab.treeOpen.add(p); else tab.treeOpen.delete(p);
  li.classList.toggle('open', open);
  li.setAttribute('aria-expanded', String(open));
  sub.hidden = !open;
  if (open && !sub.childElementCount) await renderTree(sub, p, Number(li.style.getPropertyValue('--depth')) + 1);
  if (open) scheduleThumbs();
  refreshDirDots();
}

// Zugeklappte Ordner mit Neuem darin bekommen einen kleinen Punkt.
function refreshDirDots() {
  const marks = active?.project ? marksFor(active.project) : new Map();
  const keys = [...marks.keys()];
  for (const li of treeEl.querySelectorAll('li.dir')) {
    const p = li.dataset.path + '/';
    li.classList.toggle('m-inside', keys.some((k) => k.startsWith(p)));
  }
}

function clearFileMark(p) {
  const tab = active;
  if (!tab?.project || !marksFor(tab.project).delete(p)) return;
  for (const li of treeEl.querySelectorAll('li.file')) {
    if (li.dataset.path === p) li.classList.remove('m-new', 'm-changed');
  }
  refreshDirDots();
}

function selectRow(li) {
  if (!active) return;
  for (const o of treeEl.querySelectorAll('li.sel')) if (o !== li) o.classList.remove('sel');
  li.classList.add('sel');
  active.treeSel = li.dataset.path;
  if (li.classList.contains('file')) clearFileMark(li.dataset.path);
}

async function openFile(li) {
  const tab = active;
  const p = li.dataset.path;
  if (!tab) return;
  selectRow(li);
  let r = { ok: false, reason: 'failed' };
  try { r = await bf.files.open(tab.key, p); } catch { /* bleibt failed */ }
  const name = p.split('/').pop();
  if (r.reason === 'finder') setNote(tab, 'quiet', `„${name}“ öffnet Bertfinity nicht selbst (nur Bilder, PDFs, Text-, Office-, Gestaltungs- und Mediendateien; nie Programme oder Skripte). Die Datei wird im Finder gezeigt.`);
  else if (r.reason === 'failed') setNote(tab, 'warn', `„${name}“ ließ sich nicht öffnen. Vielleicht gibt es auf diesem Mac kein Programm dafür.`);
  else if (r.reason === 'missing' || r.reason === 'outside') renderProjectPanel();
}

async function quickLook(li) {
  const p = li.dataset.path;
  if (!active) return;
  selectRow(li);
  if (qlPath === p) { qlPath = null; bf.files.closeQuickLook().catch(() => {}); return; }
  let r = false;
  try { r = await bf.files.quickLook(active.key, p); } catch { /* keine Vorschau */ }
  if (r === true) qlPath = p;
  else if (r === 'finder') setNote(active, 'quiet', `Für „${p.split('/').pop()}“ gibt es in Bertfinity keine Vorschau. Die Datei wird im Finder gezeigt.`);
}
// Kommt das Fenster wieder nach vorn, ist Quick Look meist zu (dort mit Leertaste oder Esc geschlossen).
window.addEventListener('focus', () => { qlPath = null; });

function giveToClaude(li) {
  const tab = active;
  if (!tab?.project) return;
  selectRow(li);
  const p = li.dataset.path;
  paste(`${pathRef(p.startsWith(tab.project + '/') ? p.slice(tab.project.length + 1) : p)} `);
}

const visibleRows = () => [...treeEl.querySelectorAll('li')].filter((l) => l.offsetParent !== null);
const rowOf = (e) => e.target.closest?.('#tree li');

// Kein Fokus auf den Knopf „An Claude geben“: sonst gäbe die Leertaste die Datei noch einmal.
treeEl.addEventListener('mousedown', (e) => { if (e.target.closest('.give')) e.preventDefault(); });
treeEl.addEventListener('focusin', (e) => {
  const li = rowOf(e);
  if (!li) return;
  treeFocus = li.dataset.path;
  if (!refocusing) selectRow(li);
});
treeEl.addEventListener('focusout', (e) => { if (!treeEl.contains(e.relatedTarget)) treeFocus = null; });
treeEl.addEventListener('click', (e) => {
  const li = rowOf(e);
  if (!li) return;
  if (e.target.closest('.give')) { giveToClaude(li); return; }
  if (li.classList.contains('dir')) setDirOpen(li, !li.classList.contains('open'));
  else selectRow(li);
});
treeEl.addEventListener('dblclick', (e) => {
  const li = rowOf(e);
  if (li?.classList.contains('file') && !e.target.closest('.give')) openFile(li);
});
treeEl.addEventListener('contextmenu', (e) => {
  const li = rowOf(e);
  if (!li) return;
  e.preventDefault();
  bf.spoz.reveal(li.dataset.path);
});
treeEl.addEventListener('keydown', (e) => {
  const li = rowOf(e);
  if (!li || e.altKey || e.ctrlKey) return;
  const isDir = li.classList.contains('dir');
  if (e.key === 'Enter') {
    e.preventDefault();
    if (isDir) setDirOpen(li, !li.classList.contains('open'));
    else if (e.metaKey) giveToClaude(li);
    else openFile(li);
  } else if (e.key === ' ' && !e.metaKey) {
    e.preventDefault();
    if (!isDir) quickLook(li);
  } else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && !e.metaKey) {
    e.preventDefault();
    const rows = visibleRows();
    const next = rows[rows.indexOf(li) + (e.key === 'ArrowDown' ? 1 : -1)];
    if (next) { next.focus(); selectRow(next); next.scrollIntoView({ block: 'nearest' }); }
  } else if (e.key === 'ArrowRight' && isDir && !li.classList.contains('open')) {
    e.preventDefault();
    setDirOpen(li, true);
  } else if (e.key === 'ArrowLeft') {
    e.preventDefault();
    if (isDir && li.classList.contains('open')) setDirOpen(li, false);
    else {
      const up = li.parentElement?.previousElementSibling; // zum Ordner darüber
      if (up?.tagName === 'LI') { up.focus(); selectRow(up); }
    }
  }
});

// Projektordner hat sich geändert (Hauptprozess, gebündelt): betroffene Ordner neu zeichnen.
let lastHop = 0;
bf.files.onChanged((m) => {
  const tab = tabs.get(m?.tab);
  if (!tab?.project || tab.closed) return;
  if (m.many) { if (tab === active) renderProjectPanel(); return; }
  const root = tab.project + '/';
  const marks = marksFor(tab.project);
  const dirs = new Set();
  let fresh = false;
  for (const [k, t] of arriving) if (Date.now() - t > 3000) arriving.delete(k);
  for (const c of Array.isArray(m.changes) ? m.changes : []) {
    if (typeof c?.path !== 'string' || !c.path.startsWith(root)) continue;
    dirs.add(c.path.slice(0, c.path.lastIndexOf('/')));
    thumbCache.delete(c.path);
    if (c.kind === 'gone') {
      for (const k of [...marks.keys()]) if (k === c.path || k.startsWith(c.path + '/')) marks.delete(k);
      knownPaths.delete(c.path);
      continue;
    }
    if (c.kind !== 'file') continue;
    const isNew = !!c.born && !knownPaths.has(c.path);
    if (marks.get(c.path) !== 'new') marks.set(c.path, isNew ? 'new' : 'changed');
    arriving.set(c.path, Date.now());
    if (isNew) fresh = true;
  }
  if (tab !== active) return;
  for (const ul of [treeEl, ...treeEl.querySelectorAll('ul')]) {
    if (!dirs.has(ul.dataset.dir)) continue;
    if (ul.hidden) ul.replaceChildren(); // zugeklappt: beim Aufklappen neu lesen
    else renderTree(ul, ul.dataset.dir, Number(ul.dataset.depth));
  }
  refreshDirDots();
  if (fresh) hopClaude();
});

// Pixel-Freude: Neue Datei da – Claudes Figur oben hüpft einmal (höchstens alle 20 s).
// Nur am Bild, nicht am Schild (.agent), damit die Lämpchen-Zustände unberührt bleiben.
function hopClaude() {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches || Date.now() - lastHop < 20000) return;
  lastHop = Date.now();
  for (const av of document.querySelectorAll('.agent[data-id="claude"] .av')) {
    av.classList.remove('hop');
    av.getBoundingClientRect();
    av.classList.add('hop');
    av.addEventListener('animationend', () => av.classList.remove('hop'), { once: true });
    setTimeout(() => av.classList.remove('hop'), 600); // verdeckte Figur meldet kein animationend
  }
}

// Drop überall im Fenster erlauben, Ziel-Hervorhebung auf der Zone.
const dz = $('#dropzone');
// Klick (oder Enter/Leertaste) auf die Zone: Ordner auswählen statt ziehen.
async function pickProject() {
  const dir = await bf.pickDir(active?.project || undefined);
  if (dir) openProject(dir);
}
dz.onclick = pickProject;
dz.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pickProject(); } };
window.addEventListener('dragover', (e) => { e.preventDefault(); dz.classList.add('hover'); });
window.addEventListener('dragleave', (e) => { if (!e.relatedTarget) dz.classList.remove('hover'); });
window.addEventListener('drop', async (e) => {
  e.preventDefault();
  dz.classList.remove('hover');
  if (!modal.hidden) return; // offener Dialog: nichts ins Terminal einfügen
  const paths = [...e.dataTransfer.files].map((f) => bf.pathForFile(f)).filter(Boolean);
  if (!paths.length) return;
  // Ordner auf der Projekt-Zone (oder solange kein Tab offen ist) öffnet ein Projekt.
  // Überall sonst, z. B. im Eingabefeld, werden alle Dateien und Ordner als Pfade eingefügt.
  const onZone = dz.contains(e.target) || !active?.ptyId;
  if (onZone && await bf.fs.isDir(paths[0])) return openProject(paths[0]);
  paste(paths.map((p) => `'${p.replace(/'/g, `'\\''`)}'`).join(' ') + ' '); // wie im Terminal
});

// ---------- Skills ----------
let skills = [];
let skillsToken = 0;
async function loadSkills() {
  const token = ++skillsToken;
  const list = await bf.skills.list(currentProject);
  if (token !== skillsToken) return; // ein neuerer Tab-Wechsel war schneller
  skills = list;
  renderSkills();
}
function renderSkills() {
  const q = $('#skillFilter').value.toLowerCase();
  const box = $('#skills');
  box.innerHTML = '';
  const shown = skills.filter((s) => !q || (s.command + s.description).toLowerCase().includes(q));
  $('#skillCount').textContent = skills.length;
  for (const [source, list] of Map.groupBy(shown, (s) => s.source)) {
    const h = document.createElement('div');
    h.className = 'skill-group';
    h.textContent = `${source} · ${list.length}`;
    box.append(h);
    for (const s of list) {
      const b = document.createElement('button');
      b.className = 'skill';
      b.title = s.description;
      b.innerHTML = '<span class="skill-name"></span><span class="skill-desc"></span>';
      b.querySelector('.skill-name').textContent = '/' + s.command;
      b.querySelector('.skill-desc').textContent = s.description;
      b.onclick = async () => {
        if (!active?.game) return paste(`/${s.command} `);
        createTab(); // aus dem Spiel-Tab: in einem neuen Tab mit Claude
        const tab = active;
        if (await ensureClaude(tab) && tab === active) paste(`/${s.command} `);
      };
      box.append(b);
    }
  }
}
$('#skillFilter').oninput = renderSkills;

// ---------- Rat ----------
let councilMode = 'allgemein';
for (const b of document.querySelectorAll('.council-mode button')) {
  b.onclick = () => {
    councilMode = b.dataset.mode;
    document.querySelectorAll('.council-mode button').forEach((x) => x.classList.toggle('on', x === b));
  };
}
$('#councilBtn').onclick = () => {
  pasteToClaude(councilMode === 'allgemein' ? '/bertfinity:rat-allgemein ' : '/mein-team:rat ');
};

// ---------- Stand merken (früher „Memory speichern“) ----------
const MEMORY_PROMPT = 'Speichere bitte den aktuellen Stand dieser Sitzung in deinem Memory: was erledigt ist, '
  + 'welche Entscheidungen ich getroffen habe, was noch offen ist und was der nächste Schritt wäre – '
  + 'so, dass du in einer neuen Sitzung (auch im normalen Terminal) mit „weiter“ direkt anknüpfen kannst.';
// Mit Projektordner: zusätzlich den Projektstand in <Projekt>/.bertfinity/stand.md anhängen (siehe main.js,
// „stand:prepare“). Den bekommt jeder, der den Ordner hat; Persönliches bleibt im privaten Memory.
async function memoryPrompt(tab) {
  if (!tab?.project) return MEMORY_PROMPT;
  let s = null;
  try { s = await bf.fs.prepareStand(tab.project); } catch { /* ohne Projektdatei */ }
  if (!s?.file) return MEMORY_PROMPT;
  const day = new Date().toLocaleDateString('sv-SE'); // JJJJ-MM-TT
  return `${MEMORY_PROMPT} Hänge außerdem den Projektstand unten an die Datei ${s.file} an (vorher frisch lesen, nie Bestehendes überschreiben): `
    + `eine Überschrift „## ${day} – ${s.name || 'unbekannt'}“, darunter kurz erledigt, Entscheidungen zum Projekt, offen, nächster Schritt. `
    + 'Diese Datei liegt im Projektordner und ist für alle, die damit arbeiten: nur Sachliches zum Projekt, nichts Persönliches über mich, keine Passwörter oder Zugangsdaten. '
    + 'Hat sie mehr als etwa 150 Zeilen, fasse die ältesten Einträge oben zu einem kurzen Abschnitt „## Früher“ zusammen.';
}
$('#memoryBtn').onclick = async () => {
  // Oranges Finder-Etikett: zeigt, welche Ordner mit Bertfinity bearbeitet wurden.
  if (active?.project) bf.fs.tagOrange(active.project);
  if (!await pasteToClaude(await memoryPrompt(active), true)) return; // Claude startet nicht: nichts absenden
  const tab = active;
  setTimeout(() => { if (active === tab && tab?.ptyId && tab.claudeRunning) bf.pty.write(tab.ptyId, '\r'); }, 300); // gleich absenden
};

// ---------- Browser öffnen ----------
// Nur die Erweiterung „Claude in Chrome“ kann ein Fenster anlegen, das Claude steuern darf.
// Deshalb bekommt Claude den Auftrag, statt dass Bertfinity Chrome selbst startet.
const BROWSER_PROMPT = 'Öffne bitte mit Claude in Chrome ein Browserfenster, das du steuern kannst '
  + '(tabs_context_mcp mit createIfEmpty). Gibt es schon eines, lege darin einen neuen Tab an. '
  + 'Lass es offen, rufe noch keine Seite auf und warte, was ich dort brauche. '
  + 'Ist Claude in Chrome nicht verfügbar, sag mir kurz, was fehlt (Erweiterung oder /chrome).';
let sendingButton = false;
// Schickt einen fertigen Text oder Befehl an Claude in diesem Tab. true, wenn abgesendet.
async function sendToClaude(tab, text) {
  if (tab.handoff) { noticeBox('Das Gespräch wird gerade an Claude Desktop übergeben.'); return false; }
  if (tab.codexRunning) return ensureClaude(tab); // zeigt den Hinweis, dass hier Codex läuft
  if (tab.composerSending) return false;
  let sent = false;
  if (tab.starting) await tab.starting.catch(() => {});
  if (!tab.claudeRunning && tab.ptyId && !await bf.pty.atShell(tab.ptyId)) { noticeBox('In diesem Tab läuft gerade etwas anderes. Bitte danach noch einmal klicken.'); return false; }
  if (!await ensureClaude(tab)) return false;
  // Nie in eine Rückfrage oder einen Entwurf hinein absenden.
  const pty = tab.ptyId;
  const free = () => { const f = composer.find(tab); return !tab.closed && tab.ptyId === pty && f && !f.draft; };
  const t0 = Date.now();
  while (!free() && Date.now() - t0 < 1500) await sleep(60);
  if (tab.closed) return false;
  if (!free() || tab.composerSending || tab.handoff) { noticeBox('Claudes Eingabezeile ist nicht frei. Bitte den Text dort absenden oder löschen, offene Rückfragen beantworten und noch einmal klicken.'); return false; }
  tab.composerSending = true;
  try {
    tab.term.paste(text);
    const t1 = Date.now();
    while (!composer.find(tab)?.draft && Date.now() - t1 < 2000) await sleep(60);
    await sleep(250);
    if (!tab.closed && tab.ptyId === pty && composer.find(tab)?.draft) {
      bf.pty.write(pty, '\r');
      sent = true;
      const t2 = Date.now();
      while (composer.find(tab)?.draft && Date.now() - t2 < 1500) await sleep(60);
    }
  } finally { tab.composerSending = false; }
  return sent;
}
// Für Knöpfe, die etwas an Claude schicken: immer nur einer zugleich, im Spiel-Tab in einem neuen Tab.
async function withButton(fn) {
  if (!active || sendingButton) return;
  if (active.game) createTab();
  sendingButton = true;
  try { await fn(active); } finally { sendingButton = false; }
}
$('#browserBtn').onclick = () => withButton((tab) => sendToClaude(tab, BROWSER_PROMPT));

// ---------- Am iPhone weitermachen ----------
// Claudes eigene Fernsteuerung (/remote-control): Das Gespräch läuft weiter hier am Mac, die Claude-App
// zeigt es nur. Die Zustimmung beim ersten Mal gibt der Nutzer selbst im Terminal, nie Bertfinity.
// Ist das Gespräch schon verbunden, zeigt derselbe Befehl QR-Code und „Trennen“. Ohne Namen schicken:
// Claude Code 2.1.358 nimmt einen Text dahinter als Auftrag und fängt an zu arbeiten.
$('#phoneBtn').onclick = () => withButton(async (tab) => {
  const again = tab.phone && tab.phone === tab.sessionId;
  if (!await sendToClaude(tab, '/remote-control')) return;
  if (tab === active) focusTerminal(); // sonst löst Enter bei Claudes Zustimmungsfrage den Knopf noch einmal aus
  if (again) return;
  tab.phone = tab.sessionId;
  setNote(tab, 'quiet', 'Am iPhone: Claude-App öffnen (gleiches Claude-Konto), auf „Code“ tippen und dieses Gespräch wählen. Fragt Claude hier zuerst nach deiner Zustimmung, bestätige sie im Terminal. Dieser Tab muss offen und der Mac wach bleiben. Erscheint das Gespräch am iPhone nicht, schalte oben rechts das „Ausgabefeld“ aus: Im Terminal steht dann der Grund.');
});

// ---------- In Claude Desktop weitermachen ----------
// Stand speichern lassen, Claude im Tab beenden, Gespräch mit `claude --desktop` übergeben.
// Der Befehl läuft sichtbar im Tab: richtiger Ordner, und Fehler meldet Claude selbst.
function renderHandoff() {
  const h = active?.handoff;
  $('#desktopLabel').textContent = h?.mode === 'desktop' ? `${h.step} (abbrechen)` : 'Claude Desktop';
  renderCtxHint();
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// mode 'desktop': an Claude Desktop übergeben. mode 'fresh': speichern, dann /clear
// (der Hook gibt dem neuen Gespräch den Projektstand mit; das alte bleibt unter „Frühere Gespräche“).
async function handOver(tab, mode = 'desktop') {
  const id = tab.sessionId;
  const ready = () => { const f = composer.find(tab); return f && !f.draft; };
  if (!tab.ptyId || !tab.claudeRunning) return noticeBox('In diesem Tab läuft Claude gerade nicht.');
  if (tab.claudeState !== 'off' || tab.running.size) return noticeBox('Claude arbeitet gerade oder wartet auf eine Antwort von dir. Bitte danach noch einmal klicken.');
  if (!tab.prompted || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id || '')) return noticeBox('In diesem Gespräch steht noch nichts, das übergeben werden könnte.');
  if (composer.draft(tab).trim() || !ready()) return noticeBox('Die Eingabezeile ist nicht frei. Bitte den Text absenden oder löschen, offene Rückfragen beantworten und noch einmal klicken.');

  const pty = tab.ptyId;
  const h = { mode, step: 'Speichert …', cancelled: false, submitted: false, stopped: false, failed: false, ended: false };
  h.onEvent = (ev) => {
    if (ev.session_id !== id) return;
    if (ev.event === 'UserPromptSubmit') h.submitted = true;
    if (ev.event === 'Stop' && h.submitted) h.stopped = true;
    if (ev.event === 'StopFailure') h.failed = true;
    if (ev.event === 'SessionEnd') h.ended = true;
  };
  tab.handoff = h;
  renderHandoff();
  const gone = () => tab.closed || tab.ptyId !== pty;
  // true, sobald test() stimmt; false bei Zeitablauf, Abbruch oder geschlossenem Tab.
  const until = async (test, ms, broken = () => false) => {
    const t0 = Date.now();
    while (!h.cancelled && !gone() && !broken() && Date.now() - t0 < ms) {
      if (await test()) return !h.cancelled && !gone();
      await sleep(100);
    }
    return false;
  };
  // Text einfügen und erst bestätigen, wenn er wirklich in der Eingabezeile steht.
  const say = async (text) => {
    if (!ready()) return false;
    tab.composerSending = true;
    try {
      tab.term.paste(text);
      // Auch nach „abbrechen“ noch absenden, sonst bliebe der Text in der Zeile stehen.
      const t0 = Date.now();
      while (!gone() && !composer.find(tab)?.draft && Date.now() - t0 < 2000) await sleep(60);
      await sleep(250);
      if (gone() || !composer.find(tab)?.draft) return false;
      bf.pty.write(pty, '\r');
      return true;
    } finally { tab.composerSending = false; }
  };
  const run = async () => {
    if (!await say(await memoryPrompt(tab))) return 'Der Speicher-Auftrag kam nicht bei Claude an.';
    if (!await until(() => h.submitted, 8000)) return 'Claude hat den Speicher-Auftrag nicht angenommen.';
    // Esc löst kein Stop aus; dann setzt die Rückfall-Regel claudeState auf „off“.
    const idle = () => !h.stopped && tab.claudeState === 'off';
    if (!await until(() => h.stopped, 30 * 60000, () => h.failed || h.ended || idle())) return 'Das Speichern wurde nicht fertig.';
    if (!await until(() => ready() && tab.claudeState === 'off' && !tab.running.size, 10000)) return 'Claude ist nach dem Speichern nicht zur Ruhe gekommen.';
    if (composer.draft(tab).trim()) return 'Im Eingabefeld steht inzwischen neuer Text.';
    if (mode === 'fresh') {
      h.step = 'Fängt neu an …';
      renderHandoff();
      if (!await say('/clear')) return 'Das neue Gespräch ließ sich nicht starten.';
      tab.ctx = 0;
      return null;
    }
    h.step = 'Übergibt …';
    renderHandoff();
    if (!await say('/exit')) return 'Claude ließ sich nicht beenden.';
    if (!await until(() => bf.pty.atShell(pty), 15000)) return 'Claude hat sich nicht beendet. Vielleicht wartet im Terminal eine Rückfrage.';
    tab.claudeRunning = false;
    await sleep(500); // Shell zeichnet ihre Eingabezeile
    if (h.cancelled || gone() || !await bf.pty.atShell(pty)) return 'Abgebrochen.';
    bf.pty.write(pty, `command claude --desktop --resume ${id}\r`);
    return null;
  };
  let problem;
  try { problem = await run(); } catch (e) { problem = String(e.message || e); }
  tab.handoff = null;
  renderHandoff();
  if (tab.closed || h.cancelled || !problem) return;
  noticeBox(mode === 'fresh'
    ? `${problem} Das Gespräch läuft unverändert weiter.`
    : `${problem} Das Gespräch wurde nicht an Claude Desktop übergeben.`);
}

// ---------- Hinweis bei langen Gesprächen ----------
// Je voller Claudes Gedächtnis im Gespräch ist, desto ungenauer wird es („Context Rot“).
// Ab CTX_LIMIT Tokens schlägt Bertfinity vor, den Stand zu speichern und neu anzufangen.
// „Später“ fragt erst wieder, wenn das Gespräch um CTX_SNOOZE weiter gewachsen ist.
const CTX_LIMIT = 150000;
const CTX_SNOOZE = 60000;
function renderCtxHint() {
  const t = active;
  const h = t?.handoff;
  const show = !!t && !t.game && t.claudeRunning && (
    h?.mode === 'fresh'
    || (!h && t.ctx >= CTX_LIMIT && t.ctx >= (t.ctxSnooze || 0) && t.claudeState === 'off' && !t.running.size));
  const box = $('#ctxHint');
  if (box.hidden === !show && (!show || box.dataset.step === (h?.mode === 'fresh' ? h.step : ''))) return;
  box.hidden = !show;
  box.dataset.step = h?.mode === 'fresh' ? h.step : '';
  $('#ctxText').textContent = h?.mode === 'fresh'
    ? `${h.step} Claude hält zuerst den Stand fest, dann beginnt ein neues Gespräch.`
    : 'Dieses Gespräch ist lang geworden. Claude wird dann ungenauer. Stand speichern und frisch weitermachen? Das alte Gespräch bleibt unter „Frühere Gespräche“.';
  $('#ctxFresh').hidden = h?.mode === 'fresh';
  $('#ctxLater').textContent = h?.mode === 'fresh' ? 'Abbrechen' : 'Später';
}
$('#ctxFresh').onclick = () => { if (active && !active.handoff) handOver(active, 'fresh'); };
$('#ctxLater').onclick = () => {
  if (!active) return;
  if (active.handoff?.mode === 'fresh') { active.handoff.cancelled = true; return; }
  active.ctxSnooze = (active.ctx || 0) + CTX_SNOOZE;
  renderCtxHint();
};
// Nur messen, wenn Claude eine Antwort fertig hat (Stop) oder ein Gespräch beginnt.
async function measureCtx(tab) {
  if (!tab.transcript || tab.game) return;
  try { tab.ctx = await bf.context(tab.transcript); } catch { /* egal */ }
  if (tab === active) renderCtxHint();
}

$('#desktopBtn').onclick = () => {
  if (!active) return;
  if (active.handoff) { if (active.handoff.mode === 'desktop') active.handoff.cancelled = true; return; }
  handOver(active);
};

// ---------- Start ----------
// Erst wenn auch composer.js geladen ist.
document.addEventListener('DOMContentLoaded', () => {
  renderRecent();
  restoreTabs().catch(() => { restoring = false; if (!tabs.size) createTab(); });
  loadAgents();
  loadKunden();
  bf.hookDown().then((down) => { if (down) showHookDown(); }).catch(() => {});
  sendBadge(); // nach einem Neuladen der Oberfläche: alte Dock-Zahl weg
});

// Von außen geöffnet (Spozfinder, `open -a Bertfinity`): Ordner wird zum Projekt; bei einer
// Datei wird ihr Ordner geöffnet und die Datei als @Verweis bei Claude eingefügt (nicht abgeschickt).
// Erst nach createTab() anmelden – vorher gibt es keinen Tab.
bf.onOpenPath(async (p) => {
  const isDir = await bf.fs.isDir(p);
  const dir = isDir ? p : (p.replace(/\/[^/]*$/, '') || '/');
  openProject(dir);
  if (isDir) return;
  const t0 = Date.now();
  while (Date.now() - t0 < 20000) {
    if (active?.project === dir && active.claudeRunning) break;
    await new Promise((r) => setTimeout(r, 200));
  }
  await new Promise((r) => setTimeout(r, 600));
  if (active?.project === dir && active.claudeRunning) paste(pathRef(p) + ' ');
});
