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
  term.write('\r\n\x1b[2m[Shell beendet – Enter für neue Shell]\x1b[0m\r\n');
  const once = term.onKey(() => { once.dispose(); startShell(currentProject); });
});

async function startShell(cwd, command) {
  if (ptyId) bf.pty.kill(ptyId);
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
function renderAgents() {
  const box = $('#agents');
  box.innerHTML = '';
  const main = document.createElement('div');
  main.className = 'agent main';
  main.dataset.id = 'claude';
  main.innerHTML = '<span class="light"></span><span class="name">Claude</span>';
  box.append(main, Object.assign(document.createElement('span'), { className: 'divider' }));
  for (const a of window.BF_AGENTS) {
    const el = document.createElement('div');
    el.className = 'agent';
    el.dataset.id = a.id;
    el.title = a.team ? `${a.label}-Team: ${a.team.join(', ')}` : a.label;
    el.innerHTML = `<span class="light"></span><span class="name">${a.label}</span><span class="badge" hidden></span>`;
    box.append(el);
  }
}
renderAgents();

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
  await startShell(dir, 'claude');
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
$('#councilBtn').onclick = () => {
  paste(councilMode === 'allgemein' ? '/council ' : '/bertfinity:rat ');
};

// ---------- Start ----------
loadSkills();
startShell();
