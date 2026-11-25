// Bertfinity – Oberfläche.
const $ = (sel) => document.querySelector(sel);

// ---------- Terminal ----------
const term = new Terminal({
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
});
const fit = new FitAddon.FitAddon();
term.loadAddon(fit);
term.loadAddon(new WebLinksAddon.WebLinksAddon((_e, url) => window.open(url)));
term.loadAddon(new Unicode11Addon.Unicode11Addon());
term.unicode.activeVersion = '11';
term.open($('#terminal'));
fit.fit();

let ptyId = null;
term.onData((d) => ptyId && bf.pty.write(ptyId, d));
bf.pty.onData(({ id, data }) => { if (id === ptyId) term.write(data); });
bf.pty.onExit(({ id }) => {
  if (id !== ptyId) return;
  ptyId = null;
  resetAgents();
  term.write('\r\n\x1b[2m[Shell beendet – Enter für neue Shell]\x1b[0m\r\n');
  const once = term.onKey(() => { once.dispose(); startShell(currentProject); });
});

async function startShell(cwd, command) {
  if (ptyId) bf.pty.kill(ptyId);
  resetAgents();
  term.reset();
  ptyId = await bf.pty.create({ cols: term.cols, rows: term.rows, cwd });
  if (command) bf.pty.write(ptyId, command + '\r');
  term.focus();
}

new ResizeObserver(() => {
  fit.fit();
  if (ptyId) bf.pty.resize(ptyId, term.cols, term.rows);
}).observe($('.terminal-wrap'));

// Text so ins Terminal geben, als hätte man ihn eingefügt (sicher bei Mehrzeiligem).
function paste(text) {
  if (!ptyId) return;
  bf.pty.write(ptyId, `\x1b[200~${text}\x1b[201~`);
  term.focus();
}

// ---------- Agenten-Leiste ----------
// Zustand: welche Subagenten laufen gerade (agent_id -> agent_type)?
const running = new Map();
const seenTypes = new Map(); // Schild-ID -> Set der je gesehenen Typen (fürs Aufklappen)
let claudeState = 'off';      // off | active | waiting

const prettify = (type) => window.BF_LABELS[type]
  || type.replace(/^bertfinity:/, '').replace(/^[\w-]+:/, '').replace(/^seo-/, '').replace(/^\w/, (c) => c.toUpperCase());

function chipFor(type) {
  const fixed = window.BF_AGENTS.find((a) => a.match.some((re) => re.test(type)));
  return fixed ? fixed.id : `dyn:${type}`;
}

function ensureChip(id, label, dynamic) {
  let el = document.querySelector(`.agent[data-id="${CSS.escape(id)}"]`);
  if (el) return el;
  el = document.createElement('button');
  el.className = 'agent' + (dynamic ? ' dynamic' : '');
  el.dataset.id = id;
  el.innerHTML = '<span class="light"></span><span class="name"></span><span class="badge" hidden></span>';
  el.querySelector('.name').textContent = label;
  el.onclick = (e) => { e.stopPropagation(); togglePopover(el); };
  $('#agents').append(el);
  return el;
}

function renderAgents() {
  const box = $('#agents');
  box.innerHTML = '';
  ensureChip('claude', 'Claude').classList.add('main');
  box.append(Object.assign(document.createElement('span'), { className: 'divider' }));
  for (const a of window.BF_AGENTS) ensureChip(a.id, a.label);
}
renderAgents();

function refreshLights() {
  const counts = new Map();
  for (const type of running.values()) {
    const id = chipFor(type);
    counts.set(id, (counts.get(id) || 0) + 1);
  }
  for (const el of document.querySelectorAll('.agent')) {
    const id = el.dataset.id;
    if (id === 'claude') {
      el.classList.toggle('active', claudeState === 'active');
      el.classList.toggle('waiting', claudeState === 'waiting');
      el.title = { off: 'Claude wartet auf dich', active: 'Claude arbeitet', waiting: 'Claude braucht deine Freigabe' }[claudeState];
      continue;
    }
    const n = counts.get(id) || 0;
    el.classList.toggle('active', n > 0);
    const badge = el.querySelector('.badge');
    badge.hidden = n < 2;
    badge.textContent = `×${n}`;
  }
  if (openPopover) renderPopover(openPopover);
}

bf.onHook((ev) => {
  switch (ev.event) {
    case 'SessionStart':
    case 'UserPromptSubmit':
      claudeState = 'active';
      if (ev.prompt) lastPrompt = ev.prompt;
      break;
    case 'PreToolUse':
    case 'PostToolUse':
      if (claudeState !== 'off' || ev.event === 'PreToolUse') claudeState = 'active';
      break;
    case 'Notification':
      if (ev.notification_type === 'permission_prompt') claudeState = 'waiting';
      if (ev.notification_type === 'idle_prompt') claudeState = 'off';
      break;
    case 'Stop':
    case 'StopFailure':
      claudeState = 'off';
      break;
    case 'SessionEnd':
      claudeState = 'off';
      running.clear();
      break;
    case 'SubagentStart': {
      if (!ev.agent_id || !ev.agent_type) break;
      running.set(ev.agent_id, ev.agent_type);
      const id = chipFor(ev.agent_type);
      if (!seenTypes.has(id)) seenTypes.set(id, new Set());
      seenTypes.get(id).add(ev.agent_type);
      if (id.startsWith('dyn:')) ensureChip(id, prettify(ev.agent_type), true);
      break;
    }
    case 'SubagentStop':
      running.delete(ev.agent_id);
      break;
  }
  refreshLights();
});

function resetAgents() {
  running.clear();
  claudeState = 'off';
  // Dynamische Schilder verschwinden mit der Sitzung.
  document.querySelectorAll('.agent.dynamic').forEach((el) => el.remove());
  for (const k of [...seenTypes.keys()]) if (k.startsWith('dyn:')) seenTypes.delete(k);
  refreshLights();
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
  const active = [...running.values()].filter((t) => chipFor(t) === id);
  const members = new Map((cfg?.team || []).map((m) => [m.type, m.label]));
  for (const t of seenTypes.get(id) || []) if (!members.has(t)) members.set(t, prettify(t));
  pop.innerHTML = '';
  const head = document.createElement('div');
  head.className = 'pop-head';
  head.textContent = id === 'claude' ? 'Claude (Hauptsitzung)' : (cfg ? `${cfg.label}-Team` : chip.querySelector('.name').textContent);
  pop.append(head);
  if (id === 'claude') {
    const p = document.createElement('div');
    p.className = 'pop-empty';
    p.textContent = chip.title;
    pop.append(p);
    return;
  }
  if (!members.size) {
    const p = document.createElement('div');
    p.className = 'pop-empty';
    p.textContent = active.length ? `${active.length} aktiv` : 'Gerade nicht im Einsatz';
    pop.append(p);
  }
  for (const [type, label] of members) {
    const n = active.filter((t) => t === type).length;
    const row = document.createElement('div');
    row.className = 'pop-row' + (n ? ' active' : '');
    row.innerHTML = '<span class="light"></span><span class="pop-name"></span><span class="pop-type"></span>';
    row.querySelector('.pop-name').textContent = label + (n > 1 ? ` ×${n}` : '');
    row.querySelector('.pop-type').textContent = type;
    pop.append(row);
  }
  if (cfg) renderAgentWork(cfg);
}

// ---------- Projekt / Drop-Zone ----------
let currentProject = null;

async function openProject(dir) {
  currentProject = dir;
  $('#dropzone').classList.add('compact');
  $('#project').hidden = false;
  $('#projectName').textContent = dir.split('/').pop();
  $('#projectName').title = dir;
  await renderTree($('#tree'), dir, 0);
  loadSkills();
  await startShell(dir, await bf.claudeCmd());
}

$('#projectClose').onclick = () => {
  currentProject = null;
  $('#project').hidden = true;
  $('#dropzone').classList.remove('compact');
  loadSkills();
  startShell();
};

async function renderTree(ul, dir, depth) {
  ul.innerHTML = '';
  for (const item of await bf.fs.list(dir)) {
    const li = document.createElement('li');
    li.className = item.dir ? 'dir' : 'file';
    li.style.setProperty('--depth', depth);
    li.textContent = item.name;
    li.title = item.path;
    ul.append(li);
    if (item.dir && depth < 4) {
      const sub = document.createElement('ul');
      sub.hidden = true;
      ul.append(sub);
      li.onclick = async () => {
        if (sub.hidden && !sub.childElementCount) await renderTree(sub, item.path, depth + 1);
        sub.hidden = !sub.hidden;
        li.classList.toggle('open', !sub.hidden);
      };
    } else if (!item.dir) {
      // Klick fügt @Pfad ins Terminal ein – so kann man Claude Dateien zeigen.
      li.onclick = () => paste(`@${item.path.replace(currentProject + '/', '')} `);
    }
  }
}

// Drop überall im Fenster erlauben, Ziel-Hervorhebung auf der Zone.
const dz = $('#dropzone');
window.addEventListener('dragover', (e) => { e.preventDefault(); dz.classList.add('hover'); });
window.addEventListener('dragleave', (e) => { if (!e.relatedTarget) dz.classList.remove('hover'); });
window.addEventListener('drop', async (e) => {
  e.preventDefault();
  dz.classList.remove('hover');
  const file = e.dataTransfer.files[0];
  if (!file) return;
  const p = bf.pathForFile(file);
  if (await bf.fs.isDir(p)) {
    openProject(p);
  } else {
    paste(`'${p.replace(/'/g, `'\\''`)}' `); // Datei: Pfad einfügen wie im Terminal
  }
});

// ---------- Skills ----------
let skills = [];
async function loadSkills() {
  skills = await bf.skills.list(currentProject);
  renderSkills();
}
function renderSkills() {
  const q = $('#skillFilter').value.toLowerCase();
  const box = $('#skills');
  box.innerHTML = '';
  const shown = skills.filter((s) => !q || (s.command + s.description).toLowerCase().includes(q));
  $('#skillCount').textContent = skills.length;
  const groups = Map.groupBy(shown, (s) => s.source);
  for (const [source, list] of groups) {
    const h = document.createElement('div');
    h.className = 'skill-group';
    h.textContent = `${source} · ${list.length}`;
    box.append(h);
    for (const s of list) {
      const el = document.createElement('button');
      el.className = 'skill';
      el.title = s.description;
      el.innerHTML = `<span class="skill-name"></span><span class="skill-desc"></span>`;
      el.querySelector('.skill-name').textContent = '/' + s.command;
      el.querySelector('.skill-desc').textContent = s.description;
      el.onclick = () => paste(`/${s.command} `);
      box.append(el);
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
let lastPrompt = '';
$('#councilBtn').onclick = () => {
  paste(councilMode === 'allgemein' ? '/bertfinity:rat-allgemein ' : '/bertfinity:rat ');
};

// ---------- Start ----------
loadSkills();
startShell();
