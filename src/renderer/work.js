// Bertfinity – geplante Aufgaben der Agenten (regelmäßig oder einmalig) und ihr Postfach.
// Nutzt aus renderer.js: pop, openPopover, renderPopover, closePopover, paste, term, currentProject.
let tasks = [];
let inbox = [];
let tasksRunning = [];
const DAYS = [['Mo', 1], ['Di', 2], ['Mi', 3], ['Do', 4], ['Fr', 5], ['Sa', 6], ['So', 0]];
// Claude selbst ist die Leitung: Aufgaben laufen ohne festen Agenten, Claude verteilt sie.
const CLAUDE_CFG = { id: 'claude', label: 'Claude' };
const SUGGESTIONS = {
  claude: 'Lass Research nach Neuigkeiten zu diesem Projekt suchen und SEO die wichtigsten Seiten prüfen. Fass beides zu einem Bericht mit den drei wichtigsten Prioritäten für diese Woche zusammen.',
  design: 'Schau, ob es neue Design-Trends, Schriften oder Tools gibt, die für dieses Projekt interessant sind.',
  code: 'Prüfe, ob es für die Abhängigkeiten dieses Projekts wichtige Updates oder Sicherheitswarnungen gibt.',
  seo: 'Prüfe die wichtigsten Seiten der Projekt-Website mit den claude-seo-Skills auf SEO-Probleme.',
  redaktion: 'Schlag drei aktuelle Themen für Blog oder Social Media vor, die zu diesem Projekt passen.',
  research: 'Such nach Neuigkeiten zu den Tools und Bibliotheken, die dieses Projekt verwendet.',
  qa: 'Prüfe, ob die Website des Projekts erreichbar ist und ob es kaputte Links gibt.',
  video: 'Schlag mir für dieses Projekt drei kurze Social-Media-Videos vor: Idee, Länge, Format, Schnitt-Rhythmus und Musik-Stimmung.',
};

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}
const daysText = (d) => (!d?.length || d.length === 7 ? 'täglich' : DAYS.filter(([, n]) => d.includes(n)).map(([l]) => l).join(', '));
const shortPath = (p) => (p || '').replace(/^\/Users\/[^/]+/, '~');
// Einmalige Aufgabe: „einmalig · Mi, 3.12.2026“; Datum lokal, nicht als UTC lesen.
const localDate = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const onceText = (s) => `einmalig · ${localDate(s).toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'numeric', year: 'numeric' })}`;
const isoDay = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const fmtDate = (iso) => new Date(iso).toLocaleString('de-DE', { weekday: 'short', day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' });

async function loadWork() {
  // Ist tasks.json unlesbar, alte Liste behalten; das Postfach lädt trotzdem.
  [tasks, inbox] = await Promise.all([bf.tasks.list().catch((e) => { console.error(e); return tasks || []; }), bf.inbox.list()]);
  refreshMailBadges();
  if (openPopover) renderPopover(openPopover);
}
bf.inbox.onChanged(loadWork);
bf.tasks.onChanged(loadWork);
bf.tasks.onRunning((ids) => { tasksRunning = ids; if (openPopover) renderPopover(openPopover); pollRunning(); window.gartenRefresh?.(); });

// Läufe über launchd meldet niemand: solange ein Agenten-Fenster offen ist, nachfragen.
let launchdRunning = [];
const isBusy = (id) => tasksRunning.includes(id) || launchdRunning.includes(id);
async function pollRunning() {
  if (!openPopover) return;
  const ids = await bf.tasks.runningAll().catch(() => null);
  if (!ids || ids.slice().sort().join() === launchdRunning.slice().sort().join()) return;
  launchdRunning = ids;
  if (openPopover) renderPopover(openPopover);
}
setInterval(pollRunning, 4000);

function refreshMailBadges() {
  for (const a of [CLAUDE_CFG, ...window.BF_AGENTS]) {
    const chip = document.querySelector(`.agent[data-id="${a.id}"]`);
    if (!chip) continue;
    let mail = chip.querySelector('.mail');
    if (!mail) { mail = el('span', 'mail'); chip.append(mail); }
    const unread = inbox.filter((m) => m.agent === a.id && !m.read).length;
    mail.hidden = !unread;
    mail.textContent = unread;
    mail.title = `${unread} ungelesene${unread === 1 ? 'r' : ''} Bericht${unread === 1 ? '' : 'e'}`;
  }
}

// Wird von renderPopover für die festen Agenten aufgerufen.
function renderAgentWork(cfg) {
  const mails = inbox.filter((m) => m.agent === cfg.id).slice(0, 6);
  pop.append(el('div', 'pop-section', 'Postfach'));
  if (!mails.length) pop.append(el('div', 'pop-empty', 'Noch keine Berichte'));
  for (const m of mails) {
    const waiting = /wartet/i.test(m.jobStatus || '');
    const open = (m.lessons || []).filter((l) => !l.state).length;
    const row = el('button', 'pop-mail' + (m.read ? '' : ' unread') + (m.ok ? '' : ' failed'));
    const extra = [waiting ? 'wartet auf dein OK' : '', open ? `${open} Lehre${open === 1 ? '' : 'n'} zum Prüfen` : ''].filter(Boolean);
    const date = el('span', 'pm-date', fmtDate(m.created));
    if (extra.length) date.append(' · ', el('span', 'pm-flag', extra.join(' · ')));
    row.append(el('span', 'pm-title', m.title), date);
    row.onclick = () => openReport(m, cfg);
    pop.append(row);
  }

  pop.append(el('div', 'pop-section', 'Geplante Aufgaben'));
  const mine = tasks.filter((t) => t.agent === cfg.id && !t.garten); // Wissens-Check: im Agentur-Wissen
  if (!mine.length) pop.append(el('div', 'pop-empty', 'Keine geplant'));
  for (const t of mine) {
    const row = el('div', 'pop-task' + (t.enabled ? '' : ' disabled'));
    const info = el('button', 'pt-info');
    info.title = 'Bearbeiten';
    info.append(
      el('span', 'pt-when', `${t.time} · ${t.once ? onceText(t.once) : daysText(t.days)}${t.auftrag ? ' · Auftrag' : ''}${t.done ? ' · erledigt' : t.missed ? ' · verpasst' : t.enabled ? '' : ' · pausiert'}`),
      el('span', 'pt-prompt', t.prompt),
      el('span', 'pt-dir', shortPath(t.cwd)),
    );
    info.onclick = () => openTaskForm(cfg, t);
    const busy = isBusy(t.id);
    const run = el('button', 'pt-btn' + (busy ? ' busy' : ''), busy ? '■' : '▶');
    run.title = busy ? 'Läuft gerade · klicken zum Stoppen' : 'Jetzt ausführen';
    run.onclick = busy
      ? () => confirmBox('Den laufenden Durchgang abbrechen? Die Aufgabe bleibt geplant und läuft beim nächsten Termin wieder. Ins Postfach kommt eine Notiz „abgebrochen“.',
        'Stoppen', async () => { await bf.tasks.stop(t.id).catch(() => {}); setTimeout(pollRunning, 1500); })
      : () => { bf.tasks.runNow(t.id); setTimeout(pollRunning, 1500); };
    row.append(info, run);
    pop.append(row);
  }
  const add = el('button', 'pop-add', '+ Aufgabe hinzufügen');
  add.onclick = () => openTaskForm(cfg);
  pop.append(add);
  pollRunning();
}

// ---------- Modal ----------
const modal = el('div', 'modal-back');
modal.hidden = true;
document.body.append(modal);
// Ein Dialog kann mit onDismiss selbst entscheiden, was beim Wegklicken/Escape passiert
// (z. B. erst speichern statt Änderungen still zu verwerfen).
function dismissModal() {
  const box = modal.firstElementChild;
  if (box?.onDismiss) box.onDismiss(); else closeModal();
}
modal.addEventListener('click', (e) => { if (e.target === modal) dismissModal(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !modal.hidden) dismissModal(); });

function showModal(content) {
  closePopover();
  modal.innerHTML = '';
  modal.append(content);
  modal.hidden = false;
}
function closeModal() { modal.hidden = true; modal.innerHTML = ''; focusTerminal(); }

// Kleine Rückfrage im Bertfinity-Stil (statt eines blockierenden Systemdialogs).
function confirmBox(text, okLabel, onOk) {
  const box = el('div', 'modal confirm');
  box.append(el('p', 'confirm-text', text));
  const actions = el('div', 'actions');
  const cancel = el('button', '', 'Abbrechen');
  cancel.onclick = closeModal;
  const ok = el('button', 'primary', okLabel);
  ok.onclick = () => { closeModal(); onOk(); };
  actions.append(el('span', 'spacer'), cancel, ok);
  box.append(actions);
  showModal(box);
  ok.focus();
}

function noticeBox(text) {
  const box = el('div', 'modal confirm');
  box.append(el('p', 'confirm-text', text));
  const actions = el('div', 'actions');
  const ok = el('button', 'primary', 'OK');
  ok.onclick = closeModal;
  actions.append(el('span', 'spacer'), ok);
  box.append(actions);
  showModal(box);
  ok.focus();
}

function openTaskForm(cfg, task) {
  const t = task || { agent: cfg.id, time: '09:00', days: [], prompt: SUGGESTIONS[cfg.id] || '', cwd: currentProject || '', enabled: true, allowWrite: false };
  // Vorschlag fürs Datum: heute, oder morgen, wenn 9 Uhr schon vorbei ist.
  const soon = new Date(); if (soon.getHours() >= 9) soon.setDate(soon.getDate() + 1);
  const box = el('form', 'modal');
  box.innerHTML = `
    <h2></h2>
    <label>Aufgabe<textarea name="prompt" rows="4" required></textarea></label>
    <div class="field"><span class="lbl">Wann</span><div class="seg" role="group" aria-label="Wiederholung">
      <button type="button" data-rep="repeat">Regelmäßig</button><button type="button" data-rep="once">Einmalig</button>
    </div></div>
    <div class="row">
      <label>Uhrzeit<input type="time" name="time" required></label>
      <div class="field rep-repeat"><span class="lbl">Tage</span><div class="days" role="group" aria-label="Wochentage"></div></div>
      <label class="rep-once">Datum<span class="date-row"><input type="date" name="once"><span class="weekday"></span></span></label>
    </div>
    <label>Projektordner<div class="dir-row"><input name="cwd" spellcheck="false" placeholder="/Pfad/zum/Projekt"><button type="button" class="small" data-act="pick">Ordner wählen …</button><button type="button" class="small" data-act="cur">Aktuelles Projekt</button></div></label>
    <label class="check"><input type="checkbox" name="enabled"> Aktiv</label>
    <label class="check job-only"><input type="checkbox" name="auftrag"> Als Auftrag ausführen</label>
    <p class="hint job-only">Mit Auftragsmappe. Bei wichtigen Entscheidungen hält Claude an und wartet auf dein OK im Postfach. Was das Team dabei lernt, kommt als Vorschlag ins Postfach.</p>
    <label class="check warn"><input type="checkbox" name="allowWrite"> Darf Dateien ändern und Befehle ausführen</label>
    <p class="hint warn-text" hidden>Achtung: Der Agent läuft unbeaufsichtigt und liest dabei Webseiten. Eine präparierte Seite könnte ihn zu Befehlen verleiten. Nur für vertrauenswürdige Projekte einschalten.</p>
    <label class="check sandbox-opt" hidden><input type="checkbox" name="sandbox"> Im geschützten Modus laufen</label>
    <p class="hint sandbox-opt" hidden>Befehle dürfen dann nur im Projektordner schreiben, nicht ins Internet und nicht an die üblichen Ablagen für Zugangsdaten (z. B. SSH-Schlüssel). Recherche im Web und Arbeiten im Projekt gehen weiter. Nicht möglich sind dann z. B. Programme installieren (npm install), git push oder Hochladen per Befehl.</p>
    <p class="hint">Ohne Häkchen darf der Agent nur im Projektordner lesen und im Web suchen. Läuft auch, wenn Bertfinity geschlossen ist. Schläft der Mac zur Uhrzeit, holt macOS die Aufgabe beim Aufwachen nach. Jeder Lauf verbraucht Claude-Kontingent.</p>
    <p class="error" hidden></p>
    <div class="actions">
      ${task ? '<button type="button" class="danger" data-act="del">Löschen</button>' : ''}
      <span class="spacer"></span>
      <button type="button" data-act="cancel">Abbrechen</button>
      <button type="submit" class="primary">Speichern</button>
    </div>`;
  box.querySelector('h2').textContent = `${cfg.label} · ${task ? 'Aufgabe bearbeiten' : 'Neue Aufgabe'}`;
  box.prompt.value = t.prompt;
  box.time.value = t.time;
  box.cwd.value = t.cwd;
  box.enabled.checked = t.enabled;
  box.allowWrite.checked = !!t.allowWrite;
  box.sandbox.checked = !!t.sandbox;
  box.auftrag.checked = !!t.auftrag;
  for (const n of box.querySelectorAll('.job-only')) n.hidden = cfg.id !== 'claude';
  box.once.value = t.once || isoDay(soon);
  // Regelmäßig (Wochentage) oder einmalig (Datum mit Wochentag).
  let once = !!t.once;
  const weekday = box.querySelector('.weekday');
  const syncDate = () => { weekday.textContent = box.once.value ? localDate(box.once.value).toLocaleDateString('de-DE', { weekday: 'long' }) : ''; };
  box.once.oninput = syncDate;
  const syncRep = () => {
    for (const b of box.querySelectorAll('[data-rep]')) { const on = (b.dataset.rep === 'once') === once; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); }
    box.querySelector('.rep-repeat').hidden = once;
    box.querySelector('.rep-once').hidden = !once;
  };
  for (const b of box.querySelectorAll('[data-rep]')) b.onclick = () => { once = b.dataset.rep === 'once'; syncRep(); };
  syncRep(); syncDate();
  // Eine erledigte oder verpasste einmalige Aufgabe wird beim Speichern mit neuem Termin wieder aktiv.
  if (t.done || t.missed) box.enabled.checked = true;

  const sel = new Set(t.days?.length ? t.days : DAYS.map(([, n]) => n));
  const daysBox = box.querySelector('.days');
  for (const [label, n] of DAYS) {
    const b = el('button', 'day' + (sel.has(n) ? ' on' : ''), label);
    b.type = 'button';
    b.onclick = () => { if (sel.has(n)) sel.delete(n); else sel.add(n); b.classList.toggle('on'); };
    daysBox.append(b);
  }
  const curBtn = box.querySelector('[data-act=cur]');
  curBtn.disabled = !currentProject;
  curBtn.title = currentProject ? currentProject : 'Im aktuellen Tab ist kein Projekt geöffnet';
  curBtn.onclick = () => { if (currentProject) box.cwd.value = currentProject; };
  box.querySelector('[data-act=pick]').onclick = async () => {
    const dir = await bf.pickDir(box.cwd.value || currentProject);
    if (dir) box.cwd.value = dir;
  };
  const warn = box.querySelector('.warn-text');
  const syncWarn = () => {
    warn.hidden = !box.allowWrite.checked;
    box.querySelectorAll('.sandbox-opt').forEach((e) => { e.hidden = !box.allowWrite.checked; });
  };
  box.allowWrite.onchange = syncWarn;
  syncWarn();
  box.querySelector('[data-act=cancel]').onclick = closeModal;
  const del = box.querySelector('[data-act=del]');
  if (del) del.onclick = async () => {
    const running = await bf.tasks.isRunning(t.id).catch(() => false);
    confirmBox(running
      ? 'Diese Aufgabe läuft gerade. Beim Löschen wird der laufende Durchgang abgebrochen; ins Postfach kommt nur eine Notiz „abgebrochen“. Trotzdem löschen?'
      : 'Diese Aufgabe wirklich löschen?',
    running ? 'Abbrechen und löschen' : 'Löschen', async () => { await bf.tasks.remove(t.id); loadWork(); });
  };

  const err = box.querySelector('.error');
  const fail = (msg) => { err.textContent = msg; err.hidden = false; };
  box.onsubmit = async (e) => {
    e.preventDefault();
    const cwd = box.cwd.value.trim();
    if (!once && !sel.size) return fail('Mindestens einen Tag wählen.');
    if (once) {
      if (!box.once.value) return fail('Bitte ein Datum wählen.');
      const [h, mi] = box.time.value.split(':').map(Number);
      const at = localDate(box.once.value); at.setHours(h, mi);
      if (box.enabled.checked && at <= new Date()) return fail('Datum und Uhrzeit liegen in der Vergangenheit.');
    }
    if (!cwd || !(await bf.fs.isDir(cwd))) return fail('Bitte einen existierenden Projektordner angeben.');
    try {
      const res = await bf.tasks.save({
        ...t,
        agentLabel: cfg.label,
        prompt: box.prompt.value.trim(),
        time: box.time.value,
        days: once || sel.size === 7 ? [] : [...sel],
        once: once ? box.once.value : undefined,
        done: undefined,
        cwd,
        enabled: box.enabled.checked,
        allowWrite: box.allowWrite.checked,
        sandbox: box.allowWrite.checked && box.sandbox.checked,
        auftrag: cfg.id === 'claude' && box.auftrag.checked,
      });
      await loadWork();
      if (res.task.enabled && !res.scheduled) return fail('Gespeichert, aber macOS hat den Zeitplan nicht angenommen.');
      closeModal();
    } catch (ex) { fail(String(ex.message || ex).replace(/^.*Error: /, '')); }
  };
  showModal(box);
  box.prompt.focus();
}

async function openReport(meta, cfg) {
  const text = await bf.inbox.read(meta.file);
  const box = el('div', 'modal report');
  const cost = meta.cost != null ? ` · ca. $${meta.cost.toFixed(2)}` : '';
  const job = meta.job ? ` · Auftrag: ${meta.jobStatus || 'ohne Status'}` : '';
  const head = el('div', 'report-meta', `${cfg.label} · ${new Date(meta.created).toLocaleString('de-DE')} · ${meta.seconds} s${cost}${job}`);
  const body = el('div', 'report-body');
  body.innerHTML = markdown(text);
  for (const a of body.querySelectorAll('a')) {
    a.title = a.href; // echtes Ziel zeigen, auch wenn der Linktext etwas anderes sagt
    a.onclick = (e) => { e.preventDefault(); window.open(a.href); };
  }

  // Lehren aus einem Auftrag: einzeln übernehmen oder verwerfen.
  const lessons = el('div', 'lessons');
  if (meta.lessons?.length) {
    lessons.append(el('h3', 'lessons-head', 'Was das Team gelernt hat'),
      el('p', 'hint', 'Diese Punkte schrieb Claude ohne Aufsicht. Lies sie, bevor du sie übernimmst: Übernehmen schreibt den Punkt mit Datum ins Agentur-Wissen, und Claude hält sich ab dann daran. Du kannst ihn dort jederzeit ändern oder löschen.'));
    meta.lessons.forEach((l, i) => {
      const who = l.target === 'notiz' ? `Notizen ${window.BF_AGENTS.find((a) => a.id === l.agent)?.label || l.agent}` : 'Handbuch';
      const row = el('div', 'lesson' + (l.state ? ` ${l.state}` : ''));
      row.append(el('span', 'lesson-text', l.text), el('span', 'lesson-where', `→ ${who}`));
      if (l.state) row.append(el('span', 'lesson-state', l.state === 'applied' ? 'übernommen' : 'verworfen'));
      else {
        const act = async (apply) => {
          try { await bf.inbox.lesson(meta.file, i, apply); l.state = apply ? 'applied' : 'dismissed'; openReport(meta, cfg); }
          catch (ex) { noticeBox(String(ex.message || ex).replace(/^.*Error: /, '')); }
        };
        const no = el('button', 'small', 'Verwerfen');
        no.onclick = () => act(false);
        const yes = el('button', 'small primary', 'Übernehmen');
        yes.onclick = () => act(true);
        row.append(no, yes);
      }
      lessons.append(row);
    });
  }

  const del = el('button', 'danger', 'Löschen');
  del.onclick = () => confirmBox('Diesen Bericht löschen?', 'Löschen', async () => { await bf.inbox.remove(meta.file); loadWork(); });
  const close = el('button', '', 'Schließen');
  close.onclick = closeModal;
  const cont = el('button', 'primary', meta.garten ? 'Vorschläge durchgehen' : 'Im Terminal weitermachen');
  cont.onclick = () => {
    closeModal();
    pasteToClaude(meta.garten
      ? `Hier ist der Wissens-Check: ${pathRef(meta.file)} – geh die Vorschläge mit mir einzeln durch und ändere im Agentur-Wissen nur, was ich bestätige. `
      : meta.job
      ? `Mach bitte mit dem Auftrag in der Mappe „${meta.job}“ weiter (Agentur-Ordner, auftraege/; Bericht: ${pathRef(meta.file)}). Lies sie zuerst und arbeite nach dem Skill bertfinity:auftrag. `
      : `Hier ist der Bericht vom ${cfg.label}-Agenten: ${pathRef(meta.file)} – lass uns daran weiterarbeiten. `);
  };
  const actions = el('div', 'actions');
  actions.append(del);
  if (meta.job) {
    const mappe = el('button', '', 'Mappe öffnen');
    mappe.onclick = () => openJob({ name: meta.job, status: meta.jobStatus });
    actions.append(mappe);
  }
  actions.append(el('span', 'spacer'), close, cont);
  box.append(head, body);
  if (meta.lessons?.length) box.append(lessons);
  box.append(actions);
  showModal(box);
  loadWork(); // als gelesen markiert
}

// Kleiner, sicherer Markdown-Renderer: Überschriften, Listen, fett, kursiv, Code, Links.
function markdown(src) {
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const inline = (s) => esc(s)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2">$1</a>')
    .replace(/(^|[\s(])(https?:\/\/[^\s)<]+)/g, '$1<a href="$2">$2</a>');
  const out = [];
  let list = null;
  for (const line of src.split('\n')) {
    const h = line.match(/^(#{1,4})\s+(.*)/);
    const li = line.match(/^\s*(?:[-*]|\d+\.)\s+(.*)/);
    if (li) { (list ||= []).push(`<li>${inline(li[1])}</li>`); continue; }
    if (list) { out.push(`<ul>${list.join('')}</ul>`); list = null; }
    if (h) out.push(`<h${h[1].length + 1}>${inline(h[2])}</h${h[1].length + 1}>`);
    else if (line.trim()) out.push(`<p>${inline(line)}</p>`);
  }
  if (list) out.push(`<ul>${list.join('')}</ul>`);
  return out.join('\n');
}

loadWork();
