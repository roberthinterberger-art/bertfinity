// Bertfinity – Eingabefeld über Claudes Eingabezeile.
// Das Feld ist nur sichtbar, solange Claudes leere Eingabezeile auf dem Schirm steht.
// Bei Rückfragen, Menüs, der Shell oder einem Entwurf im Terminal ist das Terminal dran.
// Erkennt eine künftige Claude-Version niemand mehr, bleibt einfach das Terminal.
const composer = (() => {
  const box = $('#composer');
  const input = $('#composerInput');
  const toggle = $('#composerToggle');
  let on = localStorage.getItem('composer') !== 'off';
  let shown = null;        // Tab, für den das Feld gerade sichtbar ist
  let missingSince = 0;
  let lastKey = 0;
  let lastRaw = 0;         // zuletzt eine Taste direkt ans Terminal gegeben
  let suggestion = '';

  const isRule = (s) => /^─{20}/.test(s);
  const text = (l) => l.translateToString(true);

  // Codex' Eingabezeile (Codex-Tab, codex.js): ein Block mit eigener Hintergrundfarbe, oben und unten eine leere
  // Zeile, dazwischen „› “ und der Cursor. Freigaben und Menüs sehen anders aus (vor dem „›“ steht dort Text, der
  // Cursor nicht im Textbereich): Dann gibt es kein Feld, das Terminal ist dran.
  function findCodex(tab) {
    if (!tab.ptyId) return null;
    const b = tab.term.buffer.active;
    const at = (y) => (y >= 0 && y < tab.term.rows ? b.getLine(b.baseY + y) : null);
    const grund = (y) => { const c = at(y)?.getCell(0); return c && c.getBgColorMode() ? `${c.getBgColorMode()}:${c.getBgColor()}` : null; };
    const farbe = grund(b.cursorY);
    if (!farbe || b.cursorX < 2) return null;
    let top = b.cursorY; let end = b.cursorY;
    while (grund(top - 1) === farbe) top--;
    while (grund(end + 1) === farbe) end++;
    if (top >= b.cursorY || end <= b.cursorY || text(at(top)).trim() || text(at(end)).trim()) return null;
    const first = at(top + 1);
    if (!/^›(\s|$)/.test(text(first)) || !first.getCell(0).isBold()) return null;
    let draft = end - top > 2;
    for (let x = 2; x < tab.term.cols && !draft; x++) {
      const c = first.getCell(x);
      if (c?.getChars().trim() && !c.isDim()) draft = true;
    }
    return { top, end, draft, hint: '' };
  }

  // Claudes Eingabezeile suchen: Linie, ❯, Linie – und der Cursor steht darin.
  function find(tab) {
    if (tab?.codexRunning) return findCodex(tab);
    if (!tab?.claudeRunning || !tab.ptyId) return null;
    const b = tab.term.buffer.active;
    const at = (i) => b.getLine(b.baseY + i);
    let top = b.cursorY;
    while (top >= 0 && at(top) && !isRule(text(at(top)))) top--;
    const first = at(top + 1);
    if (top < 0 || top === b.cursorY || !first || !/^❯(\s|$)/.test(text(first))) return null;
    let end = b.cursorY + 1;
    while (end < tab.term.rows && at(end) && !isRule(text(at(end)))) end++;
    if (end >= tab.term.rows || !at(end)) return null;
    // Blasser Text ist nur Vorschlag; die Zelle unter dem Cursor kann invertiert sein.
    let draft = end - top > 2;
    for (let x = 2; x < tab.term.cols && !draft; x++) {
      const c = first.getCell(x);
      if (c?.getChars().trim() && !c.isDim() && !(x === 2 && c.isInverse())) draft = true;
    }
    return { top, end, draft, hint: text(first).slice(2).trim() };
  }

  function place(tab, f) {
    // Über dem Ausgabefeld sitzt das Feld fest unten, wie in der Claude-App.
    if ($('#terminal').classList.contains('chat-on')) { box.style.bottom = '14px'; box.style.minHeight = ''; return; }
    const screen = tab.host.querySelector('.xterm-screen');
    const row = screen.clientHeight / tab.term.rows;
    const area = $('#terminal').clientHeight;
    box.style.bottom = `${Math.max(0, area - screen.offsetTop - (f.end + 1) * row)}px`;
    box.style.minHeight = `${3 * row}px`;
  }

  function grow() {
    input.style.height = 'auto';
    input.style.height = `${Math.min(input.scrollHeight, 200)}px`;
  }

  function hide(toTerminal) {
    if (!shown) return;
    const tab = shown;
    const hadFocus = document.activeElement === input;
    tab.composerDraft = input.value;
    shown = null;
    box.hidden = true;
    if (!toTerminal || !hadFocus || tab !== active) return;
    // Codex nimmt in einer Freigabe einzelne Buchstaben an („p“ = immer erlauben) und weiß nichts vom Tippen im
    // Feld. Darum geht die Tastatur dort nie von selbst ins Terminal, nur nach einem Klick. Ausnahme: Die Taste
    // ging eben schon ans Terminal (/ @ ! Pfeil …), dann ist dort Codex' eigene Liste offen.
    if (tab.codexRunning && on && Date.now() - lastRaw > 1000) {
      input.blur();
      setTimeout(() => {
        if (!shown && tab === active && tab.codexRunning && !tab.note && !tab.host.contains(document.activeElement)) {
          setNote(tab, 'warn', 'Codex wartet im Terminal, meist auf eine Erlaubnis. Klick ins Terminal, um zu antworten. Was du gerade getippt hast, bleibt erhalten.', { composer: true, pause: true });
        }
      }, 400);
      return;
    }
    // Wer gerade tippt, darf nicht aus Versehen eine Rückfrage beantworten.
    tab.keyGuard = lastKey + 700;
    tab.term.focus();
  }

  function show(tab, f) {
    const inTerminal = tab.host.contains(document.activeElement) || document.activeElement === document.body;
    shown = tab;
    input.value = tab.composerDraft || '';
    box.hidden = false;
    place(tab, f);
    grow();
    if (inTerminal) input.focus();
  }

  // Einmal je App-Start ein leiser Hinweis, wenn das Feld Claudes Eingabezeile in einem Gespräch
  // nie gefunden hat, obwohl Claude schon eine Antwort fertig hat und ruht (z. B. neue Claude-Version).
  // Das Terminal bleibt dabei immer benutzbar; der Hinweis verschwindet, sobald die Zeile erkannt wird.
  let hinted = false;
  function watch(tab, f) {
    if (!tab) return;
    // Hinweis „Codex wartet“: weg, sobald der Nutzer im Terminal ist oder Codex beendet wurde.
    if (tab.note?.pause && (!tab.codexRunning || tab.host.contains(document.activeElement))) setNote(tab, null);
    if (f) {
      tab.composerSeen = true;
      if (tab.note?.composer) setNote(tab, null);
      return;
    }
    if (hinted || tab.composerSeen || !tab.claudeRunning || !tab.lastStop) return;
    if (tab.claudeState !== 'off' || tab.asking || tab.running.size || Date.now() - tab.lastStop < 10000) return;
    hinted = true;
    if (!tab.note) setNote(tab, 'quiet', 'Das Eingabefeld findet Claudes Eingabezeile in diesem Tab nicht, vielleicht wegen einer neuen Claude-Version. Schreib einfach direkt im Terminal, das geht immer. Mit dem Schalter „Eingabefeld“ oben rechts kannst du das Feld auch ausschalten.', { composer: true });
  }

  function update() {
    const tab = active;
    if (shown && shown !== tab) hide(false);
    const f = on ? find(tab) : null;
    if (on) { try { watch(tab, f); } catch { /* Hinweis ist Nebensache */ } }
    if (f && (!f.draft || tab.composerSending)) {
      missingSince = 0;
      if (!shown) show(tab, f); else place(tab, f);
      suggestion = f.draft ? '' : f.hint;
      input.placeholder = suggestion || (tab.codexRunning ? 'Nachricht an Codex' : 'Nachricht an Claude');
    } else if (shown) {
      // Kurz warten: mitten im Neuzeichnen fehlt die Zeile für einen Moment.
      missingSince ||= Date.now();
      if (!on || Date.now() - missingSince > 120) { missingSince = 0; hide(true); }
    }
  }
  setInterval(update, 60);

  const clean = (s) => s.replace(/\r\n?/g, '\n').replace(/[\x00-\x09\x0b-\x1f\x7f-\x9f]/g, ' ');

  async function submit() {
    const tab = shown;
    const value = input.value;
    // Kleines Geheimnis: „easter egg“ geht nicht an Claude, sondern öffnet das Spiel (spiel.js).
    if (/^easter ?egg$/i.test(value.trim()) && typeof openEasterEgg === 'function') {
      input.value = '';
      tab.composerDraft = '';
      grow();
      openEasterEgg();
      return;
    }
    const f = find(tab);
    // Nie in eine Rückfrage hinein absenden.
    if (!value.trim() || !f || f.draft || tab.composerSending) return;
    tab.composerSending = true;
    input.value = '';
    tab.composerDraft = '';
    grow();
    let msg = clean(value);
    // Endet der Text mit @datei, würde Enter bei Codex nur den Dateivorschlag bestätigen.
    if (tab.codexRunning && /(^|\s)@\S*$/.test(msg)) msg += ' ';
    if (!tab.term.modes.bracketedPasteMode) msg = msg.replace(/\n/g, ' ');
    tab.term.paste(msg);
    // Erst bestätigen, wenn der Text wirklich in der Eingabezeile steht.
    const t0 = Date.now();
    let ready = false;
    while (!ready && Date.now() - t0 < 2000) {
      await new Promise((r) => setTimeout(r, 60));
      ready = !!find(tab)?.draft;
    }
    if (ready) {
      await new Promise((r) => setTimeout(r, 80));
      if (tab.ptyId && find(tab)?.draft) bf.pty.write(tab.ptyId, '\r');
      const t1 = Date.now();
      while (find(tab)?.draft && Date.now() - t1 < 1500) await new Promise((r) => setTimeout(r, 60));
    }
    tab.composerSending = false;
  }

  function insert(t) {
    input.setRangeText(t, input.selectionStart, input.selectionEnd, 'end');
    grow();
    input.focus();
  }

  const raw = (s) => { lastRaw = Date.now(); bf.pty.write(shown.ptyId, s); };
  input.addEventListener('input', grow);
  input.addEventListener('keydown', (e) => {
    lastKey = Date.now();
    if (!shown || e.isComposing) return;
    const empty = !input.value;
    const plain = !e.metaKey && !e.ctrlKey && !e.altKey;
    const go = (s) => { e.preventDefault(); if (!shown.composerSending) raw(s); };
    if (e.key === 'Enter' && !e.shiftKey && !e.altKey) { e.preventDefault(); submit(); }
    else if (e.key === 'Escape') go('\x1b');
    else if (e.key === 'Tab' && e.shiftKey) go('\x1b[Z');
    else if ((e.key === 'Tab' || (e.key === 'ArrowRight' && plain && !e.shiftKey)) && empty && suggestion && !suggestion.startsWith('Try ')) { e.preventDefault(); insert(suggestion); }
    else if (e.ctrlKey && /^[cor]$/.test(e.key)) go(String.fromCharCode(e.key.charCodeAt(0) - 96));
    else if (e.key === 'ArrowUp' && empty && plain) go('\x1b[A');
    // Befehle, Dateien und Shell: Claudes eigene Vorschlagsliste im Terminal benutzen.
    else if (empty && !e.metaKey && !e.ctrlKey && /^[/@!]$/.test(e.key)) go(e.key);
  });
  input.addEventListener('paste', (e) => {
    const items = [...e.clipboardData.items];
    if (items.some((i) => i.type.startsWith('image/')) && !items.some((i) => i.type === 'text/plain') && shown) {
      e.preventDefault();
      raw('\x16'); // Claude holt das Bild selbst aus der Zwischenablage
    }
  });
  $('#composerAdd').onclick = async () => {
    const files = await bf.pickFiles(active?.project || undefined);
    if (files.length) insert(files.map(pathRef).join(' ') + ' ');
  };
  $('#composerSend').onclick = () => submit();
  box.onclick = (e) => { if (e.target === box) input.focus(); };

  function setOn(v) {
    on = v;
    localStorage.setItem('composer', v ? 'on' : 'off');
    toggle.setAttribute('aria-checked', String(v));
    toggle.title = v ? 'Auf Terminal umstellen' : 'Auf Eingabefeld umstellen';
    update();
    focusTerminal();
  }
  toggle.onclick = () => setOn(!on);
  toggle.setAttribute('aria-checked', String(on));

  const draft = (tab) => (shown === tab ? input.value : tab.composerDraft || '');

  return { draft, visible: () => !!shown && shown === active, insert, update, focus: () => input.focus(), find };
})();
