// Bertfinity – Agentur-Wissen ansehen und bearbeiten (Handbuch, Notizen je Agent, Auftragsmappen,
// Kunden mit ihrer Marke) und „Auftrag geben“. Die Dateien verwaltet src/main/wissen.js.
// Nutzt aus work.js: el, showModal, closeModal, noticeBox, markdown, fmtDate;
// aus renderer.js: $, active, pasteToClaude, loadKunden, setTabKunde.

const WISSEN_HINT = 'Das Handbuch bekommen Claude und alle Agenten zu Beginn jeder Arbeit, jeder Agent dazu seine eigenen Notizen. '
  + 'Claude trägt hier ein, was das Team aus Aufträgen und deinen Rückmeldungen lernt. Du kannst alles ändern oder löschen. '
  + 'Änderungen gelten für Claude-Sitzungen und Agenten, die danach starten.';
const KUNDEN_HINT = 'Ein Kunde ist eine Marke. Lege CD-Manual, Logos und Beispiele ab und lass Claude daraus die Marke zusammenfassen. '
  + 'Wählst du links bei „Kunde“ einen Kunden für einen Tab, halten sich Claude und die Agenten dort an seine Marke.';

const ARTEN = [
  { art: 'unterlagen', title: 'CD-Manual & Unterlagen', empty: 'CD-Manual, Logos, Schriftmuster hierher ziehen' },
  { art: 'beispiele', title: 'Beispiele', empty: 'Gelungene Arbeiten als Vorbild hierher ziehen' },
];

// start: 'handbuch:', 'notiz:<id>', 'kunden' oder 'marke:<kunde>'.
async function openWissen(start) {
  let st;
  try { st = await bf.wissen.list(); } catch (e) { return noticeBox(`Das Agentur-Wissen ließ sich nicht laden: ${e.message}`); }
  let kunden = st.kunden || [];
  const box = el('div', 'modal wissen');
  const hint = el('p', 'hint');
  box.append(el('h2', '', 'Agentur-Wissen'));

  // Umschalter: Handbuch & Notizen oder Kunden.
  const seg = el('div', 'seg');
  seg.setAttribute('role', 'group');
  seg.setAttribute('aria-label', 'Bereich');
  const segWissen = el('button', '', 'Handbuch & Notizen');
  const segKunden = el('button', '', 'Kunden');
  for (const b of [segWissen, segKunden]) b.type = 'button';
  seg.append(segWissen, segKunden);
  box.append(seg, hint);

  // Auswahl: Handbuch oder Notizen eines Agenten.
  const pick = el('div', 'wissen-pick');
  const sel = el('select');
  sel.setAttribute('aria-label', 'Was bearbeiten');
  const opt = (s, value, label) => { const o = el('option', '', label); o.value = value; s.append(o); };
  opt(sel, 'handbuch:', 'Handbuch (für alle)');
  for (const n of st.notes) opt(sel, `notiz:${n.id}`, `Notizen: ${n.label}${n.size ? '' : ' (leer)'}`);
  const reveal = el('button', 'small', 'Im Finder zeigen');
  reveal.type = 'button';
  pick.append(sel, reveal);

  // Auswahl: Kunde, dazu „Neuer Kunde“.
  const kpick = el('div', 'wissen-pick');
  const ksel = el('select');
  ksel.setAttribute('aria-label', 'Kunde');
  const knew = el('button', 'small', 'Neuer Kunde');
  const kreveal = el('button', 'small', 'Im Finder zeigen');
  for (const b of [knew, kreveal]) b.type = 'button';
  kpick.append(ksel, knew, kreveal);
  const newRow = el('form', 'kunde-new');
  const newName = el('input');
  newName.placeholder = 'Name des Kunden, z. B. Bäckerei Huber';
  newName.maxLength = 80;
  newName.setAttribute('aria-label', 'Name des neuen Kunden');
  const newOk = el('button', 'small primary-small', 'Anlegen');
  const newCancel = el('button', 'small', 'Abbrechen');
  newCancel.type = 'button';
  newRow.append(newName, newCancel, newOk);
  const kempty = el('p', 'hint', 'Noch keine Kunden. Gib oben einen Namen ein und klicke auf „Anlegen“.');

  const text = el('textarea', 'wissen-text');
  text.spellcheck = false;
  text.rows = 16;
  const err = el('p', 'error');
  err.hidden = true;
  const info = el('p', 'hint wissen-info');
  info.hidden = true;

  // Dateien des Kunden: zwei Ablagen mit Ziehen & Ablegen.
  const files = el('div', 'kunde-files');
  const lists = {};
  for (const a of ARTEN) {
    const zone = el('div', 'kf-box');
    const head = el('div', 'kf-head');
    const add = el('button', 'small', 'Dateien hinzufügen …');
    add.type = 'button';
    head.append(el('span', 'kf-title', a.title), el('span', 'spacer'), add);
    const ul = el('ul', 'kf-list');
    zone.append(head, ul);
    add.onclick = async () => {
      const k = curKunde();
      if (!k) return;
      const paths = await bf.kunden.pickFiles(a.art);
      if (paths.length) await addFiles(k, a.art, paths);
    };
    zone.addEventListener('dragover', (e) => { e.preventDefault(); e.stopPropagation(); zone.classList.add('over'); });
    zone.addEventListener('dragleave', (e) => { if (!zone.contains(e.relatedTarget)) zone.classList.remove('over'); });
    zone.addEventListener('drop', async (e) => {
      e.preventDefault();
      e.stopPropagation();
      zone.classList.remove('over');
      const k = curKunde();
      const paths = [...e.dataTransfer.files].map((f) => bf.pathForFile(f)).filter(Boolean);
      if (k && paths.length) await addFiles(k, a.art, paths);
    });
    lists[a.art] = { ul, empty: a.empty };
    files.append(zone);
  }

  const kactions = el('div', 'actions kunde-actions');
  const kdel = el('button', 'danger', 'Kunde entfernen …');
  kdel.type = 'button';
  const summ = el('button', '', 'Marke zusammenfassen');
  summ.type = 'button';
  summ.title = 'Claude liest im aktiven Tab CD-Manual und Beispiele und schreibt daraus die Marke (mit Seitenzahlen). Der Tab arbeitet danach für diesen Kunden.';
  kactions.append(kdel, el('span', 'spacer'), summ);

  // Auftragsmappen: zum Nachlesen (schreiben tut sie Claude als Projektleiter).
  const jobsHead = el('div', 'manage-section', 'Auftragsmappen');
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

  const actions = el('div', 'actions');
  const saved = el('span', 'wissen-saved', 'Gespeichert');
  saved.hidden = true;
  const close = el('button', '', 'Schließen');
  close.type = 'button';
  // Ließ sich nicht speichern: fragen, ob die Änderung verworfen werden soll (Abbrechen führt zurück).
  close.onclick = async () => {
    if (await save()) return closeModal();
    const back = box;
    const q = el('div', 'modal confirm');
    q.append(el('p', 'confirm-text', 'Deine Änderung ließ sich nicht speichern. Schließen und die Änderung verwerfen?'));
    const qa = el('div', 'actions');
    const no = el('button', '', 'Zurück');
    no.onclick = () => showModal(back); // derselbe Dialog mit deinem Text
    const yes = el('button', 'danger', 'Verwerfen');
    yes.onclick = closeModal;
    qa.append(el('span', 'spacer'), no, yes);
    q.append(qa);
    showModal(q);
    no.focus();
  };
  box.onDismiss = () => close.onclick(); // Escape/Wegklicken: speichern wie „Schließen“
  const ok = el('button', 'primary', 'Speichern');
  ok.type = 'button';
  ok.onclick = () => save();
  actions.append(saved, el('span', 'spacer'), close, ok);

  box.append(pick, kpick, newRow, kempty, text, err, info, files, kactions, jobsHead, jobs, actions);

  let mode = 'wissen';
  let cur = null; // { kind, id, mtime, saved }
  const parse = (v) => { const i = v.indexOf(':'); return { kind: v.slice(0, i), id: v.slice(i + 1) }; };
  const dirty = () => cur && text.value !== cur.saved;
  const curKunde = () => (mode === 'kunden' && cur?.kind === 'marke' ? kunden.find((k) => k.id === cur.id) : null);

  async function load(value) {
    const { kind, id } = parse(value);
    const r = await bf.wissen.read(kind, id);
    cur = { kind, id, mtime: r.mtime, saved: r.text };
    text.value = r.text;
    text.placeholder = kind === 'notiz' ? 'Noch keine Notizen. Claude trägt hier ein, was dieser Agent gelernt hat. Du kannst auch selbst etwas schreiben, z. B. „Logos immer zuerst in Schwarz-Weiß zeigen.“' : '';
    err.hidden = true;
    info.hidden = true;
    saved.hidden = true;
    text.scrollTop = 0;
  }

  async function save() {
    if (!cur) return true;
    if (!dirty()) return true;
    let r;
    try { r = await bf.wissen.write(cur.kind, cur.id, text.value, cur.mtime); } catch (e) {
      showErr(e);
      err.textContent = `Speichern ging nicht: ${err.textContent}`;
      return false;
    }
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

  function fillKunden() {
    ksel.innerHTML = '';
    for (const k of kunden) opt(ksel, k.id, k.name);
  }

  function renderFiles() {
    const k = curKunde();
    for (const { art } of ARTEN) {
      const { ul, empty } = lists[art];
      ul.innerHTML = '';
      const names = k?.[art] || [];
      if (!names.length) ul.append(el('li', 'kf-empty', empty));
      for (const name of names) {
        const li = el('li');
        const n = el('span', 'kf-name', name);
        n.title = name;
        const show = el('button', 'ghost', 'zeigen');
        show.type = 'button';
        show.onclick = () => bf.kunden.reveal(k.id, art, name);
        const del = el('button', 'ghost', 'entfernen');
        del.type = 'button';
        del.title = 'In den Papierkorb legen';
        del.onclick = async () => {
          try { await bf.kunden.trashFile(k.id, art, name); } catch (e) { return showErr(e); }
          await refreshKunden();
        };
        li.append(n, show, del);
        ul.append(li);
      }
    }
  }

  const showErr = (e) => { err.textContent = String(e?.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''); err.hidden = false; };

  async function refreshKunden() {
    try { kunden = await bf.kunden.list(); } catch (e) { showErr(e); }
    renderFiles();
    if (typeof loadKunden === 'function') loadKunden();
  }

  async function addFiles(k, art, paths) {
    if (!await save()) return;
    let r;
    try { r = await bf.kunden.addFiles(k.id, art, paths); } catch (e) { return showErr(e); }
    await refreshKunden();
    err.hidden = !r.skipped.length;
    if (r.skipped.length) err.textContent = `Nicht übernommen: ${r.skipped.slice(0, 5).map((s) => `${s.name} (${s.reason})`).join(', ')}${r.skipped.length > 5 ? ' …' : ''}`;
    info.hidden = !r.added.length;
    info.textContent = r.added.length === 1 ? '1 Datei hinzugefügt. Mit „Marke zusammenfassen“ liest Claude sie aus.'
      : `${r.added.length} Dateien hinzugefügt. Mit „Marke zusammenfassen“ liest Claude sie aus.`;
  }

  // Bereich zeigen. Kunden ohne Eintrag: nur das Feld für den ersten Kunden.
  async function setMode(m, value) {
    mode = m;
    const k = m === 'kunden';
    segWissen.classList.toggle('on', !k);
    segKunden.classList.toggle('on', k);
    box.classList.toggle('kunden-mode', k);
    hint.textContent = k ? KUNDEN_HINT : WISSEN_HINT;
    pick.hidden = k;
    jobsHead.hidden = k;
    jobs.hidden = k;
    const none = k && !kunden.length;
    kpick.hidden = !k || none;
    kempty.hidden = !none;
    newRow.hidden = !none;
    newCancel.hidden = none;
    text.hidden = none;
    files.hidden = !k || none;
    kactions.hidden = !k || none;
    ok.hidden = none;
    err.hidden = true;
    info.hidden = true;
    if (!k) {
      if (value && [...sel.options].some((o) => o.value === value)) sel.value = value;
      await load(sel.value);
    } else if (!none) {
      fillKunden();
      const id = value?.startsWith('marke:') ? value.slice(6) : '';
      if (id && kunden.some((x) => x.id === id)) ksel.value = id;
      await load(`marke:${ksel.value}`);
      renderFiles();
    } else {
      cur = null;
      newName.focus();
    }
  }

  segWissen.onclick = async () => { if (mode !== 'wissen' && await save()) setMode('wissen'); };
  segKunden.onclick = async () => { if (mode !== 'kunden' && await save()) setMode('kunden'); };

  let prev = sel.value;
  sel.onchange = async () => {
    // Beim Wechseln die Änderung nicht verlieren: erst speichern.
    if (!await save()) { sel.value = prev; return; }
    prev = sel.value;
    await load(sel.value);
  };
  let kprev = '';
  ksel.onfocus = () => { kprev = ksel.value; };
  ksel.onchange = async () => {
    if (!await save()) { ksel.value = kprev; return; }
    kprev = ksel.value;
    await load(`marke:${ksel.value}`);
    renderFiles();
  };
  reveal.onclick = () => cur && bf.wissen.reveal(cur.kind, cur.id);
  kreveal.onclick = () => { const k = curKunde(); if (k) bf.kunden.reveal(k.id); };

  knew.onclick = () => { newRow.hidden = false; newCancel.hidden = false; newName.value = ''; newName.focus(); };
  newCancel.onclick = () => { if (kunden.length) newRow.hidden = true; else newName.value = ''; };
  newRow.onsubmit = async (e) => {
    e.preventDefault();
    if (!newName.value.trim()) { newName.focus(); return; }
    if (!await save()) return;
    let r;
    try { r = await bf.kunden.create(newName.value); } catch (e2) { return showErr(e2); }
    if (r.exists) {
      err.textContent = `Einen Kunden „${r.name}“ gibt es schon. Wähle ihn in der Liste oder nimm einen anderen Namen (z. B. für eine Untermarke).`;
      err.hidden = false;
      newName.focus();
      return;
    }
    newRow.hidden = true;
    await refreshKunden();
    await setMode('kunden', `marke:${r.id}`);
    info.textContent = `„${r.name}“ ist angelegt. Lege jetzt CD-Manual und Beispiele ab.`;
    info.hidden = false;
  };

  kdel.onclick = async () => {
    const k = curKunde();
    if (!k || !await save()) return;
    confirmTrash(k);
  };

  summ.onclick = async () => {
    const k = curKunde();
    if (!k || !await save()) return;
    if (!k.unterlagen.length && !k.beispiele.length) {
      err.textContent = 'Lege zuerst das CD-Manual oder Beispiele ab, damit Claude etwas zum Lesen hat.';
      err.hidden = false;
      return;
    }
    closeModal();
    if (active) await setTabKunde(active, k.id, true);
    pasteToClaude(markePrompt(k));
  };

  text.oninput = () => { saved.hidden = true; };

  const startKunden = start === 'kunden' || start?.startsWith('marke:');
  await setMode(startKunden ? 'kunden' : 'wissen', start);
  prev = sel.value;
  showModal(box);
  if (!text.hidden) {
    text.focus();
    text.setSelectionRange(0, 0);
    text.scrollTop = 0;
  } else newName.focus();
}

// Auftrag an Claude: aus den Unterlagen die Kurzfassung der Marke schreiben.
function markePrompt(k) {
  const d = k.dir;
  return `Fasse bitte die Marke von „${k.name}“ zusammen. Lies alle Unterlagen in „${d}/unterlagen“ (CD-Manual, Logos, Schriftmuster) und sieh dir die Beispiele in „${d}/beispiele“ an. `
    + `Schreib dann „${d}/marke.md“ neu, mit den Abschnitten Farben (mit HEX, RGB, CMYK und Pantone, soweit angegeben), Schriften (Familie, Schnitte, wofür), `
    + 'Logo (Varianten, Schutzraum, Mindestgröße, was verboten ist), Bildsprache, Tonalität und Do & Don\'t. '
    + 'Setz hinter jede Angabe die Quelle mit Seitenzahl in Klammern, z. B. (CD-Manual S. 12). Halte es kurz, höchstens etwa eine Seite (rund 3.000 Zeichen), denn Claude bekommt die Marke bei jedem Start mit. '
    + `Lass die erste Zeile „# Marke: ${k.name}“ und den Abschnitt „Gelernt“ mit allem, was darin steht, so wie sie sind. `
    + 'Erfinde nichts: Was die Unterlagen nicht sagen, lass weg oder schreib „offen“. Sag mir am Ende kurz, was fehlt.';
}

// Rückfrage vor dem Entfernen. „Abbrechen“ führt zurück zum Kunden.
function confirmTrash(k) {
  const box = el('div', 'modal confirm');
  box.append(el('p', 'confirm-text', `„${k.name}“ mit allen Unterlagen und Beispielen in den Papierkorb legen? Projekte, die diesem Kunden zugeordnet sind, haben danach keinen Kunden mehr.`));
  const actions = el('div', 'actions');
  const cancel = el('button', '', 'Abbrechen');
  cancel.onclick = () => openWissen(`marke:${k.id}`);
  const ok = el('button', 'danger', 'In den Papierkorb');
  ok.onclick = async () => {
    try { await bf.kunden.trash(k.id); } catch (e) { return noticeBox(`Der Kunde ließ sich nicht entfernen: ${e.message}`); }
    if (typeof loadKunden === 'function') await loadKunden();
    openWissen('kunden');
  };
  actions.append(el('span', 'spacer'), cancel, ok);
  box.append(actions);
  showModal(box);
  cancel.focus();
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
