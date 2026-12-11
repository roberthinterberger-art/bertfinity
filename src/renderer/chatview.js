// Bertfinity – Ausgabefeld: Claudes Gespräch lesbar wie in der Claude-App.
// Quelle ist der Verlauf, den Claude Code ohnehin mitschreibt (Pfad kommt über die Hooks).
// Das Terminal läuft darunter weiter. Es kommt nach vorn, sobald dort etwas zu tun ist:
// Freigaben, Rückfragen, Menüs, ein Entwurf in Claudes Eingabezeile oder Claude läuft nicht.
const chatview = (() => {
  const view = $('#chat');
  const list = $('#chatList');
  const busy = $('#chatBusy');
  const queueBox = $('#chatQueue');
  const toggle = $('#chatToggle');
  const composerToggle = $('#composerToggle');
  let on = localStorage.getItem('chat') !== 'off';
  let rendered = null;      // Tab, dessen Verlauf gerade im DOM steht
  let shown = false;
  let missingSince = 0;
  let reading = false;

  // ---------- Markdown (klein, sicher: erst maskieren, dann formatieren) ----------
  const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  function inline(s) {
    const codes = [];
    s = esc(s).replace(/`([^`\n]+)`/g, (_, c) => `\u0000${codes.push(c) - 1}\u0000`);
    s = s
      .replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2">$1</a>')
      .replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
      .replace(/(^|[^\w*])\*([^*\n]+)\*(?!\w)/g, '$1<em>$2</em>')
      .replace(/(^|[\s(])(https?:\/\/[^\s<)]+)/g, '$1<a href="$2">$2</a>');
    s = s.replace(/(^|[\s(])((?:~|\/Users|\/Volumes)\/[^\s<)"]*[^\s<)".,:;!?])/g, '$1<span class="maybe-path" data-path="$2">$2</span>');
    return s.replace(/\u0000(\d+)\u0000/g, (_, i) => (looksLikePath(codes[i])
      ? `<code class="maybe-path" data-path="${codes[i]}">${codes[i]}</code>` : `<code>${codes[i]}</code>`));
  }

  // ---------- Dateinamen anklickbar: Klick zeigt die Datei in Spozfinder ----------
  // `codes` ist schon maskiert; ein Pfad hat keine Leerzeichen und keine Code-Zeichen.
  const looksLikePath = (c) => c.length < 400 && !/\s/.test(c) && !/^[a-z]+:\/\//i.test(c)
    && !/[(){}=$*;|,]/.test(c) && (c.includes('/') || /\.[A-Za-z0-9]{1,8}(:\d+(-\d+)?)?$/.test(c));
  function resolvePath(p, base) {
    p = p.replace(/:\d+(-\d+)?(:\d+)?$/, ''); // Zeilennummer weg
    if (p.startsWith('/') || p.startsWith('~/')) return p;
    return base ? `${base.replace(/\/$/, '')}/${p.replace(/^\.\//, '')}` : null;
  }
  async function markPaths(tab) {
    const els = [...list.querySelectorAll('.maybe-path:not([data-checked])')];
    if (!els.length) return;
    const abs = els.map((el) => { el.dataset.checked = '1'; return resolvePath(el.dataset.path, tab?.project); });
    const ok = new Set(await bf.fs.existing(abs.filter(Boolean)));
    els.forEach((el, i) => {
      if (!abs[i] || !ok.has(abs[i])) return;
      el.classList.add('file-link');
      el.dataset.abs = abs[i];
      el.title = 'In Spozfinder zeigen';
    });
    addShots(tab, els, abs, ok);
  }

  // ---------- Bilder aus dem Projekt unter dem Absatz, der sie nennt ----------
  // Nur Bilder (und PDFs, die schon ein Vorschaubild in der Dateiliste haben) im Projektordner,
  // die es gibt. Das Bild ist ein gerastertes Vorschaubild aus dem Hauptprozess (PNG als
  // data:-Adresse), nie die Datei selbst und nie SVG. Höchstens vier je Antwort.
  const SHOT = /\.(png|jpe?g|webp|gif|svg)$/i;
  const SHOTS_MAX = 4;
  const shotsOf = new WeakMap(); // .chat-text -> { seen, n, extra, row, more }
  function addShots(tab, els, abs, ok) {
    if (!tab?.project) return;
    const root = tab.project.replace(/\/$/, '') + '/';
    els.forEach((el, i) => {
      const p = abs[i];
      if (!p || !ok.has(p) || !p.startsWith(root) || p.includes('/../')) return;
      if (!SHOT.test(p) && !(/\.pdf$/i.test(p) && typeof hasThumb === 'function' && hasThumb(p))) return;
      const msg = el.closest('.chat-text');
      const block = el.closest('.chat-text > *');
      if (!msg || !block) return;
      let st = shotsOf.get(msg);
      if (!st) shotsOf.set(msg, (st = { seen: new Set(), n: 0, extra: 0, row: null, more: null }));
      if (st.seen.has(p)) return;
      st.seen.add(p);
      if (st.n >= SHOTS_MAX) {
        st.extra++;
        st.more ||= Object.assign(document.createElement('span'), { className: 'chat-shots-more' });
        st.more.textContent = `+${st.extra} weitere in der Dateiliste`;
        st.row?.append(st.more);
        return;
      }
      st.n++;
      let row = block.nextElementSibling;
      if (!row?.classList.contains('chat-shots')) {
        row = document.createElement('div');
        row.className = 'chat-shots';
        block.after(row);
      }
      st.row = row;
      row.append(shotTile(tab, p));
    });
  }
  function shotTile(tab, p) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chat-shot';
    b.dataset.abs = p;
    b.title = 'Klick: Vorschau';
    const img = document.createElement('img');
    img.alt = '';
    img.draggable = false;
    const name = document.createElement('span');
    name.className = 'chat-shot-name';
    name.textContent = p.split('/').pop();
    b.append(img, name);
    const drop = () => { const row = b.parentElement; b.remove(); if (row && !row.querySelector('.chat-shot')) row.remove(); };
    let tries = 0;
    const load = () => bf.files.thumb(tab.key, p, 'big').then((r) => {
      const url = r?.url;
      if (typeof url === 'string' && /^data:image\/png;base64,/.test(url)) img.src = url;
      else if (r?.retry && ++tries <= 4 && b.isConnected) setTimeout(load, 800 * tries);
      else drop();
    }, drop);
    load();
    return b;
  }
  function markdown(src) {
    const lines = src.replace(/\r\n?/g, '\n').split('\n');
    let html = '';
    let i = 0;
    const isTableRow = (l) => /^\s*\|.*\|\s*$/.test(l);
    const cells = (l) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
    while (i < lines.length) {
      const l = lines[i];
      const fence = l.match(/^\s*(```|~~~)/);
      if (fence) {
        const body = [];
        i++;
        while (i < lines.length && !lines[i].trim().startsWith(fence[1])) body.push(lines[i++]);
        i++;
        html += `<pre><code>${esc(body.join('\n'))}</code></pre>`;
        continue;
      }
      if (!l.trim()) { i++; continue; }
      const h = l.match(/^(#{1,6})\s+(.*)/);
      if (h) { const n = Math.min(h[1].length + 2, 6); html += `<h${n}>${inline(h[2])}</h${n}>`; i++; continue; }
      if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(l)) { html += '<hr>'; i++; continue; }
      if (isTableRow(l) && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1] || '')) {
        const head = cells(l);
        i += 2;
        let rows = '';
        while (i < lines.length && isTableRow(lines[i])) rows += `<tr>${cells(lines[i++]).map((c) => `<td>${inline(c)}</td>`).join('')}</tr>`;
        html += `<div class="table"><table><thead><tr>${head.map((c) => `<th>${inline(c)}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table></div>`;
        continue;
      }
      if (/^\s*>/.test(l)) {
        const body = [];
        while (i < lines.length && /^\s*>/.test(lines[i])) body.push(lines[i++].replace(/^\s*>\s?/, ''));
        html += `<blockquote>${markdown(body.join('\n'))}</blockquote>`;
        continue;
      }
      const li = l.match(/^(\s*)([-*+]|\d+[.)])\s+(.*)/);
      if (li) {
        const ordered = /\d/.test(li[2]);
        const indent = li[1].length;
        let items = '';
        while (i < lines.length) {
          const m = lines[i].match(/^(\s*)([-*+]|\d+[.)])\s+(.*)/);
          if (m && m[1].length <= indent) { items += `<li>${inline(m[3])}`; i++; }
          else if (lines[i].trim() && /^\s+/.test(lines[i])) {
            // eingerückt: Unterliste oder Fortsetzung
            const sub = [];
            while (i < lines.length && lines[i].trim() && /^\s+/.test(lines[i]) && !(lines[i].match(/^(\s*)([-*+]|\d+[.)])\s/)?.[1].length <= indent)) sub.push(lines[i++].slice(indent + 2));
            items += /^\s*([-*+]|\d+[.)])\s/.test(sub[0]) ? markdown(sub.join('\n')) : ' ' + inline(sub.join(' '));
          } else break;
          // Leerzeile zwischen Punkten gehört noch zur Liste
          if (!lines[i]?.trim() && lines[i + 1]?.match(/^(\s*)([-*+]|\d+[.)])\s/)?.[1].length === indent) i++;
        }
        html += ordered ? `<ol>${items}</ol>` : `<ul>${items}</ul>`;
        continue;
      }
      const para = [];
      while (i < lines.length && lines[i].trim() && !/^\s*(```|~~~|#{1,6}\s|>|([-*+]|\d+[.)])\s)/.test(lines[i]) && !isTableRow(lines[i])) para.push(lines[i++]);
      if (!para.length) para.push(lines[i++]);
      html += `<p>${para.map(inline).join('<br>')}</p>`;
    }
    return html;
  }

  // ---------- Werkzeuge zusammenfassen wie in der Claude-App ----------
  const KINDS = [
    [/^Bash$/, 'Befehl ausgeführt', (n) => `${n} Befehle ausgeführt`],
    [/^Read$/, 'Datei gelesen', (n) => `${n} Dateien gelesen`],
    [/^(Edit|Write|NotebookEdit)$/, 'Datei geändert', (n) => `${n} Dateien geändert`],
    [/^(Grep|Glob)$/, 'gesucht', (n) => `${n}-mal gesucht`],
    [/^(WebSearch|WebFetch)$/, 'im Web nachgesehen', (n) => `${n}-mal im Web nachgesehen`],
    [/^(Agent|Task)$/, 'Agent eingesetzt', (n) => `${n} Agenten eingesetzt`],
    [/^Skill$/, 'Skill geladen', (n) => `${n} Skills geladen`],
    [/^ToolSearch$/, 'Werkzeuge geladen', () => 'Werkzeuge geladen'],
    [/^mcp__claude-in-chrome__/, 'im Browser gearbeitet', () => 'im Browser gearbeitet'],
    [/^(TodoWrite|TaskCreate|TaskUpdate)$/, 'Aufgabenliste geführt', () => 'Aufgabenliste geführt'],
    [/^AskUserQuestion$/, 'Rückfrage gestellt', (n) => `${n} Rückfragen gestellt`],
    [/./, 'Werkzeug benutzt', (n) => `${n} Werkzeuge benutzt`],
  ];
  const kindOf = (name) => KINDS.findIndex(([re]) => re.test(name));
  function summary(tools) {
    const counts = new Map();
    for (const t of tools) { const k = kindOf(t.name); counts.set(k, (counts.get(k) || 0) + 1); }
    const parts = [...counts].map(([k, n]) => (n === 1 ? KINDS[k][1] : KINDS[k][2](n)));
    const shown = parts.slice(0, 3).join(', ');
    const text = shown.charAt(0).toUpperCase() + shown.slice(1);
    return parts.length > 3 ? `${text} +${parts.length - 3}` : text;
  }
  const label = (name) => name.replace(/^mcp__[^_]+(__)?/, '').replace(/^claude-in-chrome__/, '') || name;

  function toolGroup() {
    const el = document.createElement('details');
    el.className = 'chat-tools';
    el.innerHTML = '<summary><span class="chat-tools-text"></span><span class="chat-tools-arrow">›</span></summary><ul></ul>';
    el.tools = [];
    return el;
  }
  function addTool(group, t) {
    group.tools.push(t);
    group.querySelector('.chat-tools-text').textContent = summary(group.tools);
    const li = document.createElement('li');
    const name = document.createElement('span');
    name.className = 'chat-tool-name';
    name.textContent = label(t.name);
    if (t.file) { li.className = 'file-link'; li.dataset.abs = t.file; li.title = `${t.file}\nKlick: in Spozfinder zeigen`; }
    li.append(name, document.createTextNode(t.detail ? ` ${t.detail}` : ''));
    group.querySelector('ul').append(li);
  }

  function append(items) {
    let last = list.lastElementChild;
    for (const it of items) {
      if (it.k === 'queue') continue;
      if (it.k === 'tool') {
        if (!last?.classList.contains('chat-tools')) { last = toolGroup(); list.append(last); }
        addTool(last, it);
        continue;
      }
      const el = document.createElement('div');
      if (it.k === 'user') {
        el.className = 'chat-user';
        el.textContent = it.text;
      } else {
        el.className = 'chat-text';
        el.innerHTML = markdown(it.text);
      }
      list.append(el);
      last = el;
    }
    markPaths(rendered);
  }

  // ---------- Verlauf nachladen ----------
  async function pull(tab) {
    if (reading || !tab?.transcript) return;
    reading = true;
    try {
      if (!tab.chat || tab.chat.file !== tab.transcript) tab.chat = { file: tab.transcript, offset: 0, items: [], queue: [] };
      const c = tab.chat;
      const r = await bf.transcript(c.file, c.offset);
      if (r.error || tab.chat !== c) return;
      if (r.offset < c.offset || (r.reset && c.offset)) { c.items = []; c.queue = []; if (rendered === tab) { list.textContent = ''; } }
      c.offset = r.offset;
      if (!r.items.length) return;
      for (const it of r.items) if (it.k === 'queue') queueOp(c.queue, it);
      r.items = r.items.filter((it) => it.k !== 'queue');
      if (!r.items.length) return;
      c.items.push(...r.items);
      if (c.items.length > 1500) c.items.splice(0, c.items.length - 1500);
      if (rendered === tab) {
        const stick = view.scrollHeight - view.scrollTop - view.clientHeight < 80;
        append(r.items);
        if (stick) view.scrollTop = view.scrollHeight;
      }
    } finally { reading = false; }
  }

  // ---------- Warteschlange ----------
  function queueOp(q, it) {
    if (it.op === 'add') q.push({ text: it.text, hidden: it.hidden });
    else if (it.op === 'shift') q.shift();
    else if (it.op === 'clear') q.length = 0;
    else if (it.op === 'remove') {
      const i = q.findIndex((e) => e.text === it.text);
      if (i >= 0) q.splice(i, 1);
    }
  }
  let queueKey = '';
  function renderQueue(tab) {
    const q = shown && tab?.chat ? tab.chat.queue.filter((e) => !e.hidden) : [];
    const key = q.map((e) => e.text).join('\u0000');
    if (key === queueKey) return;
    queueKey = key;
    queueBox.textContent = '';
    queueBox.hidden = !q.length;
    if (!q.length) return;
    for (const e of q) {
      const el = document.createElement('div');
      el.className = 'chat-user chat-queued';
      el.textContent = e.text;
      queueBox.append(el);
    }
    const note = document.createElement('div');
    note.className = 'chat-queued-label';
    note.textContent = q.length === 1 ? 'Wartet – wird gelesen, sobald Claude so weit ist' : `${q.length} Nachrichten warten – werden gelesen, sobald Claude so weit ist`;
    queueBox.append(note);
    const stick = view.scrollHeight - view.scrollTop - view.clientHeight < 160;
    if (stick) view.scrollTop = view.scrollHeight;
  }

  function renderAll(tab) {
    rendered = tab;
    list.textContent = '';
    if (tab?.chat) append(tab.chat.items.slice(-400));
    view.scrollTop = view.scrollHeight;
  }

  // ---------- Wann das Ausgabefeld zeigen ----------
  function wanted(tab) {
    if (!on || !composerOn() || !tab?.claudeRunning || !tab.transcript || !tab.ptyId) return false;
    if (tab.claudeState === 'waiting' || tab.asking) return false;
    const f = composer.find(tab);
    if (f) return !f.draft || !!tab.composerSending;
    // Keine freie Eingabezeile: nur während Claude arbeitet (dann zeigt das Terminal nur den Fortschritt).
    return tab.claudeState === 'active';
  }

  function setShown(v) {
    if (shown === v) return;
    shown = v;
    view.hidden = !v;
    $('#terminal').classList.toggle('chat-on', v);
    if (v) view.scrollTop = view.scrollHeight;
    composer.update();
    if (!v && !composer.visible()) active?.term.focus();
  }

  function update() {
    const tab = active;
    if (rendered !== tab) renderAll(tab);
    const want = wanted(tab);
    if (want) { missingSince = 0; setShown(true); }
    else if (shown) {
      // Kurz warten: beim Neuzeichnen fehlt Claudes Eingabezeile für einen Moment.
      missingSince ||= Date.now();
      if (!on || Date.now() - missingSince > 250) { missingSince = 0; setShown(false); }
    }
    busy.hidden = !(shown && tab?.claudeState === 'active');
    // Mit Esc abgebrochen: Claude holt Wartendes zurück in die Eingabezeile, ohne es zu vermerken.
    if (tab?.chat?.queue.length) {
      if (tab.claudeState === 'off') {
        tab.chat.idleSince ||= Date.now();
        if (Date.now() - tab.chat.idleSince > 4000) tab.chat.queue.length = 0;
      } else tab.chat.idleSince = 0;
    }
    renderQueue(tab);
  }
  setInterval(update, 80);
  setInterval(() => { if (on && active?.transcript) pull(active); }, 400);

  view.addEventListener('click', (e) => {
    const shot = e.target.closest('.chat-shot');
    if (shot) {
      e.preventDefault();
      if (rendered) bf.files.quickLook(rendered.key, shot.dataset.abs).catch(() => {});
      if (typeof clearFileMark === 'function' && rendered === active) clearFileMark(shot.dataset.abs);
      return;
    }
    const f = e.target.closest('.file-link');
    if (f) { e.preventDefault(); bf.spoz.reveal(f.dataset.abs); return; }
    const a = e.target.closest('a[href]');
    if (a) { e.preventDefault(); window.open(a.href); }
  });

  // ---------- Schalter ----------
  function composerOn() { return composerToggle.getAttribute('aria-checked') === 'true'; }
  function sync() {
    const usable = composerOn();
    toggle.setAttribute('aria-checked', String(on && usable));
    toggle.disabled = !usable;
    toggle.title = !usable ? 'Braucht das Eingabefeld' : on ? 'Ausgabe im Terminal zeigen' : 'Ausgabe lesbar wie in der Claude-App zeigen';
  }
  toggle.onclick = () => {
    on = !on;
    localStorage.setItem('chat', on ? 'on' : 'off');
    sync();
    update();
    focusTerminal();
  };
  composerToggle.addEventListener('click', () => setTimeout(() => { sync(); update(); }));
  sync();

  return { visible: () => shown, update };
})();
