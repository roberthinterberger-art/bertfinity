// Bertfinity – Agentur-Wissen ansehen und bearbeiten (Handbuch, Notizen je Agent, Auftragsmappen)
// und „Auftrag geben“. Die Dateien verwaltet src/main/wissen.js.
// Nutzt aus work.js: el, showModal, closeModal, noticeBox, markdown, fmtDate; aus renderer.js: $, pasteToClaude.

const WISSEN_HINT = 'Das Handbuch bekommen Claude und alle Agenten zu Beginn jeder Arbeit, jeder Agent dazu seine eigenen Notizen. '
  + 'Claude trägt hier ein, was das Team aus Aufträgen und deinen Rückmeldungen lernt. Du kannst alles ändern oder löschen. '
  + 'Änderungen gelten für Claude-Sitzungen und Agenten, die danach starten.';

async function openWissen(start) {
  let st;
  try { st = await bf.wissen.list(); } catch (e) { return noticeBox(`Das Agentur-Wissen ließ sich nicht laden: ${e.message}`); }
  const box = el('div', 'modal wissen');
  box.append(el('h2', '', 'Agentur-Wissen'), el('p', 'hint', WISSEN_HINT));

  // Auswahl: Handbuch oder Notizen eines Agenten.
  const pick = el('div', 'wissen-pick');
  const sel = el('select');
  sel.setAttribute('aria-label', 'Was bearbeiten');
  const opt = (value, label) => { const o = el('option', '', label); o.value = value; sel.append(o); };
  opt('handbuch:', 'Handbuch (für alle)');
  for (const n of st.notes) opt(`notiz:${n.id}`, `Notizen: ${n.label}${n.size ? '' : ' (leer)'}`);
  const reveal = el('button', 'small', 'Im Finder zeigen');
  reveal.type = 'button';
  pick.append(sel, reveal);
  const text = el('textarea', 'wissen-text');
  text.spellcheck = false;
  text.rows = 16;
  const err = el('p', 'error');
  err.hidden = true;
  box.append(pick, text, err);

  let cur = null; // { kind, id, mtime, saved }
  const parse = (v) => { const [kind, id = ''] = v.split(':'); return { kind, id }; };
  const dirty = () => cur && text.value !== cur.saved;

  async function load(value) {
    const { kind, id } = parse(value);
    const r = await bf.wissen.read(kind, id);
    cur = { kind, id, mtime: r.mtime, saved: r.text };
    text.value = r.text;
    text.placeholder = kind === 'notiz' ? 'Noch keine Notizen. Claude trägt hier ein, was dieser Agent gelernt hat. Du kannst auch selbst etwas schreiben, z. B. „Logos immer zuerst in Schwarz-Weiß zeigen.“' : '';
    err.hidden = true;
    saved.hidden = true;
  }

  async function save() {
    if (!cur) return true;
    if (!dirty()) return true;
    const r = await bf.wissen.write(cur.kind, cur.id, text.value, cur.mtime);
    if (!r.ok) {
      err.textContent = 'Die Datei wurde inzwischen geändert, vermutlich von Claude. Kopiere deine Änderung, wähle den Eintrag neu und füge sie wieder ein.';
      err.hidden = false;
      return false;
    }
    cur.mtime = r.mtime;
    cur.saved = text.value;
    saved.hidden = false;
    return true;
  }

  let prev = sel.value;
  sel.onchange = async () => {
    // Beim Wechseln die Änderung nicht verlieren: erst speichern.
    if (!await save()) { sel.value = prev; return; }
    prev = sel.value;
    await load(sel.value);
  };
  reveal.onclick = () => cur && bf.wissen.reveal(cur.kind, cur.id);

  // Auftragsmappen: zum Nachlesen (schreiben tut sie Claude als Projektleiter).
  box.append(el('div', 'manage-section', 'Auftragsmappen'));
  const jobs = el('div', 'wissen-jobs');
  if (!st.jobs.length) jobs.append(el('p', 'hint', 'Noch keine. Über „Auftrag geben“ plant Claude einen größeren Auftrag, verteilt ihn an die Agenten und führt dazu eine Mappe.'));
  for (const j of st.jobs.slice(0, 30)) {
    const row = el('button', 'wissen-job');
    row.type = 'button';
    const open = j.status && !/^(fertig|erledigt|abgebrochen)/i.test(j.status);
    row.append(el('span', 'wj-title', j.title), el('span', 'wj-status' + (open ? ' open' : ''), `${j.status || 'ohne Status'} · ${fmtDate(new Date(j.mtime).toISOString())}`));
    row.onclick = async () => { if (await save()) openJob(j); };
    jobs.append(row);
  }
  box.append(jobs);

  const actions = el('div', 'actions');
  const saved = el('span', 'wissen-saved', 'Gespeichert');
  saved.hidden = true;
  const close = el('button', '', 'Schließen');
  close.type = 'button';
  close.onclick = async () => { if (await save()) closeModal(); };
  const ok = el('button', 'primary', 'Speichern');
  ok.type = 'button';
  ok.onclick = () => save();
  actions.append(saved, el('span', 'spacer'), close, ok);
  box.append(actions);
  text.oninput = () => { saved.hidden = true; };

  if (start && [...sel.options].some((o) => o.value === start)) sel.value = start;
  prev = sel.value;
  await load(sel.value);
  showModal(box);
  text.focus();
  text.setSelectionRange(0, 0);
  text.scrollTop = 0;
}

async function openJob(job) {
  const r = await bf.wissen.read('auftrag', job.name);
  const box = el('div', 'modal report');
  box.append(el('div', 'report-meta', `Auftragsmappe · ${job.status || 'ohne Status'} · ${job.name}`));
  const body = el('div', 'report-body');
  // Häkchen im Plan als Kästchen zeigen.
  const ticks = r.text.replace(/^(\s*(?:[-*]|\d+\.)\s+)\[[xX]\]/gm, '$1☑').replace(/^(\s*(?:[-*]|\d+\.)\s+)\[ \]/gm, '$1☐');
  body.innerHTML = markdown(ticks);
  for (const a of body.querySelectorAll('a')) a.onclick = (e) => { e.preventDefault(); window.open(a.href); };
  box.append(body);
  const actions = el('div', 'actions');
  const back = el('button', '', 'Zurück');
  back.onclick = () => openWissen();
  const reveal = el('button', '', 'Im Finder zeigen');
  reveal.onclick = () => bf.wissen.reveal('auftrag', job.name);
  const resume = el('button', 'primary', 'In Claude weitermachen');
  resume.title = 'Claude liest die Mappe und macht dort weiter, wo der Auftrag steht';
  resume.onclick = () => {
    closeModal();
    pasteToClaude(`Mach bitte mit dem Auftrag in der Mappe „${job.name}“ weiter (Agentur-Ordner, auftraege/). Lies sie zuerst und arbeite nach dem Skill bertfinity:auftrag.`);
  };
  actions.append(reveal, el('span', 'spacer'), back, resume);
  box.append(actions);
  showModal(box);
}

$('#wissenBtn').onclick = (e) => { e.stopPropagation(); openWissen(); };
$('#orderBtn').onclick = () => pasteToClaude('/bertfinity:auftrag ');
