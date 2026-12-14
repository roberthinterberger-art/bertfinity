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

  // Speicherort: nur auf diesem Mac oder (teilweise) im gemeinsamen Ordner.
  const g = st.gemeinsam || { aktiv: false };
  const TEIL_OF = { handbuch: 'handbuch', thema: 'handbuch', notiz: 'notizen', marke: 'kunden' };
  const locked = (teil) => !!(g.aktiv && g[teil] && g.gesperrt);
  const ortRow = el('div', 'wissen-ort' + (!g.aktiv ? '' : !g.erreichbar ? ' on weg' : g.gesperrt ? ' on ro' : ' on'));
  const ortText = el('span', 'wo-text');
  if (!g.aktiv) ortText.textContent = 'Gespeichert nur auf diesem Mac.';
  else {
    const teile = [g.handbuch && 'Handbuch', g.kunden && 'Kunden', g.notizen && 'Notizen', g.agenten && 'eigene Agenten'].filter(Boolean).join(', ');
    ortText.textContent = `Gemeinsam (${g.ort}): ${teile}${!g.erreichbar ? ' · nicht erreichbar' : g.gesperrt ? ' · nur lesen' : ''}`;
    ortText.title = g.ordner;
  }
  const ortBtn = el('button', 'small', g.aktiv ? 'Einstellen …' : 'Gemeinsam nutzen …');
  ortBtn.type = 'button';
  ortBtn.onclick = async () => { if (await save()) openGemeinsam(g); };
  ortRow.append(ortText, ortBtn);
  box.append(seg, ortRow, hint);
  if (g.aktiv && g.gesperrt) box.append(el('p', 'hint wissen-lock', g.gesperrt));
  if (g.konflikte?.length) {
    const warn = el('div', 'wissen-konflikt');
    warn.append(el('span', '', `Konfliktkopie im gemeinsamen Ordner: ${g.konflikte.slice(0, 3).join(', ')}${g.konflikte.length > 3 ? ' …' : ''}. Da haben zwei Macs gleichzeitig geschrieben. Übernimm, was fehlt, und lege die Kopie in den Papierkorb.`));
    const show = el('button', 'small', 'Zeigen');
    show.type = 'button';
    show.onclick = () => bf.gemeinsam.reveal(g.konflikte[0]);
    warn.append(show);
    box.append(warn);
  }

  // Auswahl: Handbuch oder Notizen eines Agenten.
  const pick = el('div', 'wissen-pick');
  const sel = el('select');
  sel.setAttribute('aria-label', 'Was bearbeiten');
  const opt = (s, value, label) => { const o = el('option', '', label); o.value = value; s.append(o); };
  opt(sel, 'handbuch:', 'Handbuch (für alle)');
  for (const t of st.themen || []) opt(sel, `thema:${t.id}`, `Handbuch-Thema: ${t.title}`);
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
  const addBtns = {};
  for (const a of ARTEN) {
    const zone = el('div', 'kf-box');
    const head = el('div', 'kf-head');
    const add = el('button', 'small', 'Dateien hinzufügen …');
    add.type = 'button';
    addBtns[a.art] = add;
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
      if (locked('kunden')) return showErr(g.gesperrt);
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

  // Wissens-Check: Claude prüft Handbuch, Themen, Notizen und Marken und schlägt Aufräumen vor (ändert nichts).
  const gartenHead = el('div', 'manage-section', 'Wissens-Check');
  const garten = el('div', 'wissen-garten');
  const gHint = el('p', 'hint', 'Claude liest Handbuch, Themen, Notizen und Marken und sucht, was sich widerspricht, doppelt steht oder veraltet ist. '
    + 'Geändert wird dabei nichts. Der Bericht kommt in Claudes Postfach; dort gehst du die Vorschläge mit Claude durch.');
  const gRow = el('div', 'wg-row');
  const gLabel = el('label', 'wg-on');
  const gOn = el('input');
  gOn.type = 'checkbox';
  gLabel.append(gOn, document.createTextNode(' Jede Woche am'));
  const gDay = el('select');
  gDay.setAttribute('aria-label', 'Wochentag');
  for (const [l, n] of [['Montag', 1], ['Dienstag', 2], ['Mittwoch', 3], ['Donnerstag', 4], ['Freitag', 5], ['Samstag', 6], ['Sonntag', 0]]) opt(gDay, String(n), l);
  const gTime = el('input');
  gTime.type = 'time';
  gTime.setAttribute('aria-label', 'Uhrzeit');
  const gNow = el('button', 'small', 'Jetzt prüfen');
  gNow.type = 'button';
  const gState = el('span', 'wg-state');
  gRow.append(gLabel, gDay, gTime, el('span', 'spacer'), gNow);
  garten.append(gHint, gRow, gState);
  let gartenAus = false; // ließ sich nicht laden: Abschnitt bleibt ausgeblendet
  async function gartenLoad() {
    let gs;
    try { gs = await bf.garten.get(); } catch { gartenAus = true; garten.hidden = true; gartenHead.hidden = true; return; }
    gOn.checked = gs.enabled;
    gDay.value = String(gs.day);
    gTime.value = gs.time;
    gNow.disabled = gs.running;
    gState.textContent = gs.running ? 'Läuft gerade … der Bericht kommt in Claudes Postfach.'
      : gs.last ? `Letzter Bericht: ${fmtDate(gs.last.created)} – ${gs.last.title}` : 'Noch kein Bericht.';
  }
  async function gartenSave() {
    try {
      const r = await bf.garten.set({ enabled: gOn.checked, day: Number(gDay.value), time: gTime.value || '08:00' });
      if (gOn.checked && !r.scheduled) gState.textContent = 'Gespeichert, aber macOS hat den Zeitplan nicht angenommen.';
      else gState.textContent = gOn.checked ? `Geplant: jeden ${gDay.selectedOptions[0].textContent} um ${gTime.value || '08:00'} Uhr.` : 'Kein regelmäßiger Check.';
    } catch (e) { gOn.checked = !gOn.checked; showErr(e); }
  }
  gOn.onchange = gartenSave;
  gDay.onchange = () => gOn.checked && gartenSave();
  gTime.onchange = () => gOn.checked && gartenSave();
  gNow.onclick = async () => {
    gNow.disabled = true;
    try {
      if (await bf.garten.runNow()) gState.textContent = 'Läuft … das dauert ein paar Minuten. Der Bericht kommt in Claudes Postfach.';
      else { gState.textContent = 'Der Check läuft schon.'; }
    } catch (e) { gNow.disabled = false; showErr(e); }
  };
  gartenLoad();
  window.gartenRefresh = () => { if (garten.isConnected) gartenLoad(); }; // work.js: wenn ein Lauf endet

  // Auftragsmappen: zum Nachlesen (schreiben tut sie Claude als Projektleiter).
  // Mit Projekt im Tab: dessen Mappen oben (Projektordner der Mappe gleich dem Projekt oder es liegt darin,
  // gleiche Regel wie im Hook), die anderen eingeklappt darunter, dazu ein Knopf zum Ziele-Graphen.
  const proj = (active?.project || '').replace(/\/+$/, '');
  const gehoert = (j) => mappeGehoert(proj, j);
  const jobsHead = el('div', 'manage-section wissen-jobs-head', proj ? `Aufträge in ${proj.split('/').pop()}` : 'Auftragsmappen');
  if (proj && typeof window.openZiele === 'function') {
    const zg = el('button', 'small wissen-ziele', 'Ziele-Graph öffnen');
    zg.type = 'button';
    zg.title = 'Ziele dieses Projekts als 3D-Graph';
    zg.onclick = async () => { if (await save()) window.openZiele(); };
    jobsHead.append(zg);
  }
  const jobs = el('div', 'wissen-jobs');
  const zeile = (j) => {
    const row = el('button', 'wissen-job');
    row.type = 'button';
    const open = j.status && !/^(fertig|erledigt|abgebrochen)/i.test(j.status);
    row.append(el('span', 'wj-title', j.title), el('span', 'wj-status' + (open ? ' open' : ''), `${j.status || 'ohne Status'} · ${fmtDate(new Date(j.mtime).toISOString())}`));
    row.title = `${j.title} – ${j.status || 'ohne Status'}`;
    row.onclick = async () => { if (await save()) openJob(j); };
    return row;
  };
  const alle = st.jobs;
  const meine = proj ? alle.filter(gehoert) : alle.slice(0, 30);
  const andere = proj ? alle.filter((j) => !gehoert(j)) : [];
  if (!st.jobs.length) jobs.append(el('p', 'hint', 'Noch keine. Über „Auftrag geben“ plant Claude einen größeren Auftrag, verteilt ihn an die Agenten und führt dazu eine Mappe.'));
  else if (!meine.length) jobs.append(el('p', 'hint', 'Für dieses Projekt noch keine.'));
  for (const j of meine) jobs.append(zeile(j));
  if (andere.length) {
    const mehr = el('details', 'wissen-andere');
    mehr.append(el('summary', '', `Andere Aufträge (${andere.length})`));
    for (const j of andere) mehr.append(zeile(j));
    jobs.append(mehr);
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

  box.append(pick, kpick, newRow, kempty, text, err, info, files, kactions, gartenHead, garten, jobsHead, jobs, actions);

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
    // Gemeinsames Wissen, das hier nur gelesen werden darf: nicht bearbeitbar.
    const ro = locked(TEIL_OF[kind]);
    text.readOnly = ro;
    ok.disabled = ro;
    for (const b of [knew, kdel, summ, ...Object.values(addBtns)]) b.disabled = locked('kunden');
    text.placeholder = kind === 'notiz' ? 'Noch keine Notizen. Claude trägt hier ein, was dieser Agent gelernt hat. Du kannst auch selbst etwas schreiben, z. B. „Logos immer zuerst in Schwarz-Weiß zeigen.“' : '';
    err.hidden = true;
    info.hidden = true;
    saved.hidden = true;
    text.scrollTop = 0;
  }

  async function save() {
    if (!cur) return true;
    if (!dirty() || text.readOnly) return true;
    let r;
    try { r = await bf.wissen.write(cur.kind, cur.id, text.value, cur.mtime); } catch (e) {
      showErr(e);
      err.textContent = `Speichern ging nicht: ${err.textContent}`;
      return false;
    }
    if (!r.ok) {
      err.textContent = g.aktiv && g[TEIL_OF[cur.kind]]
        ? 'Die Datei wurde inzwischen geändert, von Claude oder einem Kollegen. Kopiere deine Änderung, wähle den Eintrag neu und füge sie wieder ein.'
        : 'Die Datei wurde inzwischen geändert, vermutlich von Claude. Kopiere deine Änderung, wähle den Eintrag neu und füge sie wieder ein.';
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
        del.disabled = locked('kunden');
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
    segWissen.setAttribute('aria-pressed', String(!k));
    segKunden.setAttribute('aria-pressed', String(k));
    box.classList.toggle('kunden-mode', k);
    hint.textContent = k ? KUNDEN_HINT : WISSEN_HINT;
    pick.hidden = k;
    jobsHead.hidden = k;
    jobs.hidden = k;
    gartenHead.hidden = k || gartenAus;
    garten.hidden = k || gartenAus;
    const none = k && !kunden.length;
    if (none && locked('kunden')) kempty.textContent = g.erreichbar ? 'Im gemeinsamen Ordner gibt es noch keine Kunden.' : 'Die Kunden liegen im gemeinsamen Ordner, und der ist gerade nicht erreichbar.';
    kpick.hidden = !k || none;
    kempty.hidden = !none;
    newRow.hidden = !none || locked('kunden');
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
    confirmTrash({ ...k, shared: !!(g.aktiv && g.kunden) });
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

// ---------- Gemeinsam nutzen: Handbuch, Kunden und Notizen in einem geteilten Ordner ----------
const GEMEINSAM_HINT = 'Mehrere Kollegen können dasselbe Handbuch, dieselben Kunden, Notizen und eigenen Agenten nutzen. Dazu wählt jeder in Bertfinity '
  + 'denselben geteilten Ordner: OneDrive, Dropbox, Google Drive, iCloud Drive, Box, ein Netzlaufwerk oder ein eigener Server '
  + '(Nextcloud, Synology, WebDAV, SMB). Alles, was am Mac als Ordner erscheint, geht. Auftragsmappen bleiben immer auf diesem Mac.';

async function openGemeinsam(g) {
  const box = el('div', 'modal gemeinsam');
  box.append(el('h2', '', 'Wissen gemeinsam nutzen'), el('p', 'hint', GEMEINSAM_HINT));

  const seg = el('div', 'seg');
  const segAus = el('button', '', 'Nur auf diesem Mac');
  const segAn = el('button', '', 'Gemeinsamer Ordner');
  for (const b of [segAus, segAn]) b.type = 'button';
  seg.append(segAus, segAn);
  box.append(seg);

  const body = el('div', 'gm-body');
  // Ordner
  let wahl = g.aktiv ? { ordner: g.ordner, ort: g.ort } : null;
  body.append(el('div', 'manage-section', 'Ordner'));
  const ordnerRow = el('div', 'gm-ordner');
  const ordnerText = el('span', 'gm-pfad');
  const showOrdner = () => {
    ordnerText.textContent = wahl ? `${wahl.ort}: ${wahl.ordner}` : 'Noch kein Ordner gewählt.';
    ordnerText.classList.toggle('leer', !wahl);
  };
  showOrdner();
  ordnerRow.append(ordnerText);
  body.append(ordnerRow);
  const orte = el('div', 'gm-orte');
  body.append(orte, el('p', 'hint', 'Ein Klick öffnet die Auswahl in diesem Ort. Wählst du den ganzen Ort, legt Bertfinity darin den Ordner „Bertfinity Wissen“ an. '
    + 'Kollegen wählen später genau diesen Ordner, nachdem du ihn in der Cloud mit ihnen geteilt hast. Eigener Server: im Finder mit „Gehe zu › Mit Server verbinden …“ verbinden oder den Sync-Client (Nextcloud, Synology Drive …) installieren, dann erscheint er hier.'));
  const pick = async (start) => {
    const r = await bf.gemeinsam.pick(start);
    if (!r) return;
    wahl = r;
    showOrdner();
    // Ordner wird schon genutzt (Kollege hat ihn eingerichtet): nichts hineinkopieren vorschlagen.
    mit.checked = !r.schonGenutzt;
    updateMit();
    mitInfo.textContent = r.schonGenutzt ? 'In diesem Ordner liegt schon Wissen, vermutlich von einem Kollegen. Es wird übernommen.' : '';
    err.hidden = true;
  };
  const addOrt = (name, p) => {
    const b = el('button', 'small', name);
    b.type = 'button';
    b.title = p;
    b.onclick = () => pick(p);
    orte.insertBefore(b, other);
  };
  const other = el('button', 'small', 'Anderer Ordner …');
  other.type = 'button';
  other.onclick = () => pick(wahl?.ordner);
  const suche = el('span', 'hint', 'Suche Cloud-Ordner …');
  orte.append(suche, other);
  bf.gemeinsam.orte().then((list) => {
    suche.textContent = list.length ? '' : 'Keine Cloud-Ordner gefunden.';
    if (list.length) suche.remove();
    for (const o of list) addOrt(o.name, o.path);
  }).catch(() => suche.remove());

  // Was geteilt wird
  body.append(el('div', 'manage-section', 'Was teilen'));
  const check = (label, desc, on) => {
    const l = el('label', 'check');
    const cb = el('input');
    cb.type = 'checkbox';
    cb.checked = on;
    const t = el('span');
    t.append(document.createTextNode(label), el('small', '', ` ${desc}`));
    l.append(cb, t);
    body.append(l);
    return cb;
  };
  const cbKunden = check('Kunden', '– Marken mit CD-Manual und Beispielen', g.aktiv ? !!g.kunden : true);
  const cbHand = check('Handbuch', '– wie gearbeitet wird, Vorlieben, Gelerntes', g.aktiv ? !!g.handbuch : true);
  const cbNotes = check('Notizen der Agenten', '– was jeder Agent dazugelernt hat', g.aktiv ? !!g.notizen : false);
  const cbAgenten = check('Eigene Agenten', '– aus „Agenten verwalten“, für alle im Team', g.aktiv ? !!g.agenten : false);

  body.append(el('div', 'manage-section', 'Auf diesem Mac'));
  const cbRo = check('Nur lesen', '– Bertfinity sperrt hier das Bearbeiten und bittet Claude, nichts einzutragen', !!g.nurLesen);
  body.append(el('p', 'hint', 'Wirklich sicher ist nur ein Leserecht: Wer nichts ändern darf, bekommt den Ordner in der Cloud oder auf dem Server nur zum Lesen geteilt. Bertfinity erkennt das von selbst.'));
  const mit = check('Mein bisheriges Wissen mitnehmen', '– kopiert, was im Ordner noch fehlt; überschreibt nichts', true);
  const mitInfo = el('p', 'hint');
  body.append(mitInfo);
  const mitRow = mit.closest('label');
  body.append(el('p', 'hint', 'Tipp für OneDrive, iCloud und Google Drive: Rechtsklick auf den Ordner › „Immer auf diesem Gerät behalten“. Sonst muss Claude beim Start erst warten, bis die Dateien geladen sind.'));
  box.append(body);

  const err = el('p', 'error');
  err.hidden = true;
  box.append(err);

  let an = g.aktiv;
  const setAn = (v) => {
    an = v;
    segAus.classList.toggle('on', !v);
    segAn.classList.toggle('on', v);
    segAus.setAttribute('aria-pressed', String(!v));
    segAn.setAttribute('aria-pressed', String(v));
    body.hidden = !v;
    err.hidden = true;
  };
  segAus.onclick = () => setAn(false);
  segAn.onclick = () => setAn(true);
  setAn(g.aktiv);
  // Mitnehmen anbieten, wenn etwas Neues geteilt wird: anderer Ordner oder neu angehakter Teil.
  const teilCbs = { kunden: cbKunden, handbuch: cbHand, notizen: cbNotes, agenten: cbAgenten };
  const neueTeile = () => {
    const neu = {};
    for (const [t, cb] of Object.entries(teilCbs)) neu[t] = cb.checked && (!g.aktiv || !wahl || wahl.ordner !== g.ordner || !g[t]);
    return neu;
  };
  const updateMit = () => { mitRow.hidden = cbRo.checked || !Object.values(neueTeile()).some(Boolean); };
  updateMit();
  for (const cb of [cbRo, ...Object.values(teilCbs)]) cb.addEventListener('change', updateMit);

  const actions = el('div', 'actions');
  const cancel = el('button', '', 'Abbrechen');
  cancel.type = 'button';
  cancel.onclick = () => openWissen();
  box.onDismiss = cancel.onclick;
  const ok = el('button', 'primary', 'Übernehmen');
  ok.type = 'button';
  ok.onclick = async () => {
    err.hidden = true;
    let r;
    try {
      if (!an) r = await bf.gemeinsam.save(null);
      else {
        if (!wahl) { err.textContent = 'Bitte zuerst einen Ordner wählen.'; err.hidden = false; return; }
        ok.disabled = true;
        ok.textContent = 'Einen Moment …';
        r = await bf.gemeinsam.save({
          ordner: wahl.ordner, kunden: cbKunden.checked, handbuch: cbHand.checked, notizen: cbNotes.checked, agenten: cbAgenten.checked,
          nurLesen: cbRo.checked, mitnehmen: !mitRow.hidden && mit.checked ? neueTeile() : false,
        });
      }
    } catch (e) {
      ok.disabled = false;
      ok.textContent = 'Übernehmen';
      err.textContent = String(e?.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
      err.hidden = false;
      return;
    }
    if (typeof loadKunden === 'function') loadKunden();
    const msg = [];
    if (!an) msg.push(g.aktiv ? `Das Wissen liegt wieder nur auf diesem Mac, mit dem Stand von vor dem Teilen${g.agenten ? ' (auch deine eigenen Agenten)' : ''}. Der gemeinsame Ordner bleibt, wie er ist.` : '');
    else {
      msg.push('Das gemeinsame Wissen ist eingerichtet.');
      if (r.bericht?.kopiert.length) msg.push(`Mitgenommen: ${r.bericht.kopiert.slice(0, 8).join(', ')}${r.bericht.kopiert.length > 8 ? ' …' : ''}.`);
      if (r.bericht?.vorhanden.length) msg.push(`Gab es dort schon, nicht überschrieben: ${r.bericht.vorhanden.slice(0, 8).join(', ')}${r.bericht.vorhanden.length > 8 ? ' …' : ''}.`);
      if (r.nurLesbar) msg.push('Für diesen Ordner hast du nur Leserechte, deshalb ist das Wissen hier nur zum Lesen.');
      if (cbAgenten.checked && !g.agenten) msg.push('Deine bisherigen eigenen Agenten legt Bertfinity solange beiseite; schaltest du das Teilen aus, sind sie wieder da.');
      if (!cbAgenten.checked && g.agenten) msg.push('Die eigenen Agenten werden nicht mehr geteilt: Hier gelten wieder deine von vor dem Teilen.');
      if (typeof loadAgents === 'function') loadAgents();
    }
    msg.push('Es gilt für Claude-Sitzungen, die ab jetzt starten. In einem laufenden Tab: /exit und claude neu starten.');
    const done = el('div', 'modal confirm');
    done.append(el('p', 'confirm-text', msg.filter(Boolean).join(' ')));
    const a = el('div', 'actions');
    const back = el('button', 'primary', 'OK');
    back.onclick = () => openWissen();
    a.append(el('span', 'spacer'), back);
    done.append(a);
    done.onDismiss = back.onclick;
    showModal(done);
    back.focus();
  };
  actions.append(el('span', 'spacer'), cancel, ok);
  box.append(actions);
  showModal(box);
  ok.focus();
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
  box.append(el('p', 'confirm-text', `„${k.name}“ mit allen Unterlagen und Beispielen in den Papierkorb legen? Projekte, die diesem Kunden zugeordnet sind, haben danach keinen Kunden mehr.${k.shared ? ' Der Kunde liegt im gemeinsamen Ordner: Er verschwindet damit für alle Kollegen.' : ''}`));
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

// Gehört eine Mappe zum Projekt? Ihr Projektordner ist das Projekt oder enthält es; Mappen ohne
// Projektordner gehören zu jedem Projekt. Gleiche Regel wie openJobs() in hooks/wissen.mjs.
function mappeGehoert(projekt, job) {
  const p = String(projekt || '').replace(/\/+$/, '');
  if (!p) return false;
  if (!job?.projekt) return true;
  return p === job.projekt || p.startsWith(`${job.projekt}/`);
}

async function openJob(job, opts = {}) {
  const r = await bf.wissen.read('auftrag', job.name);
  if (typeof r?.text !== 'string' || !r.text) return; // Mappe inzwischen weg
  const box = el('div', 'modal report');
  const status = job.status || r.text.slice(0, 4000).match(/^\*{0,2}Status:\*{0,2}\s*(.+)$/im)?.[1].replace(/\*+/g, '').trim().slice(0, 120);
  box.append(el('div', 'report-meta', `Auftragsmappe · ${status || 'ohne Status'} · ${job.name}`));
  const body = el('div', 'report-body');
  // Häkchen im Plan als Kästchen zeigen.
  // Plan-Zeichen aus dem Skill auftrag: [~] läuft, [!] gescheitert, [?] wartet auf dich.
  const SYM = { x: '☑', X: '☑', ' ': '☐', '~': '◐', '!': '✕', '?': '◇' };
  const ticks = r.text.replace(/^(\s*(?:[-*]|\d+\.)\s+)\[([ xX~!?])\]/gm, (_m, pre, c) => pre + SYM[c]);
  body.innerHTML = markdown(ticks);
  for (const a of body.querySelectorAll('a')) a.onclick = (e) => { e.preventDefault(); window.open(a.href); };
  box.append(body);
  const actions = el('div', 'actions');
  const back = el('button', '', opts.vomStreifen ? 'Schließen' : 'Zurück');
  back.onclick = () => (opts.vomStreifen ? closeModal() : openWissen());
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
