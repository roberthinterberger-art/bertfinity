// Bertfinity – Einrichtung „Lightroom Classic verbinden …“ (Menü „Bertfinity“).
// Alles Technische (Plugin kopieren, Stufe, Katalog-Sicherung, MCP für claude) macht main/lightroom.js.
// Nutzt aus work.js: el, showModal, closeModal.
(() => {
  const MARKE = 'Adobe und Lightroom sind eingetragene Marken oder Marken von Adobe in den USA und/oder anderen Ländern. '
    + 'Die Bertfinity Fotobrücke ist nicht von Adobe und wird von Adobe weder unterstützt noch geprüft. '
    + 'Sie beruht auf lightroom-mcp von Marcin Skalski (MIT-Lizenz).';
  const kurz = (p) => (p || '').replace(/^\/Users\/[^/]+/, '~');
  let offen = false;
  let busy = 0; // während einer Aktion nicht von außen neu zeichnen (sonst verschwindet die Meldung)

  // „Plugin in Lightroom installieren“: bei der Einrichtung und, wenn das Plugin bei „an“ fehlt, zum Nachinstallieren.
  function installKnopf(zeig) {
    const go = el('button', 'primary', 'Plugin in Lightroom installieren');
    go.type = 'button';
    go.onclick = async () => {
      go.disabled = true;
      busy++;
      const r = await bf.lightroom.install();
      busy--;
      if (r?.ok) openLightroom('Installiert. Jetzt Lightroom Classic neu starten und in Bertfinity einen neuen Tab öffnen.');
      else { go.disabled = false; zeig(r?.grund || 'Das ging nicht.', false); }
    };
    return go;
  }

  async function openLightroom(meldung) {
    let st;
    try { st = await bf.lightroom.status(); } catch { return; }
    offen = true;
    const box = el('div', 'modal lightroom');
    box.setAttribute('aria-labelledby', 'lrTitel');
    const h = el('h2', '', 'Lightroom Classic verbinden');
    h.id = 'lrTitel';
    box.append(h, el('p', 'lr-intro', 'Mit der Bertfinity Fotobrücke kann Claude in deinem Katalog von Adobe® Lightroom® Classic suchen, '
      + 'Fotos, Stichwörter und Entwicklungseinstellungen ansehen und dir Vorschläge machen. Ändern darf Claude nur, wenn du es unten eigens erlaubst.'));

    // Stand
    box.append(el('div', 'manage-section', 'Stand'));
    const rows = el('dl', 'lr-rows');
    const row = (k, v, cls) => { rows.append(el('dt', '', k), el('dd', cls || '', v)); };
    row('Lightroom Classic', st.lrInstalliert ? `gefunden${st.lrVersion ? ` (Version ${st.lrVersion})` : ''}${st.lrLaeuft ? ', läuft gerade' : ''}` : 'nicht gefunden', st.lrInstalliert ? '' : 'lr-warn');
    row('Verbindung', !st.an ? 'aus' : st.verwaltetAnders ? 'an (Lesen oder Ändern stellt die andere Fassung ein)'
      : st.loeschen ? 'an: Lesen, Ändern und Löschen' : st.aendern ? 'an: Lesen und Ändern' : 'an: nur Lesen');
    if (st.an) {
      row('Plugin', st.verwaltetAnders ? `wird von der anderen Bertfinity-Fassung verwaltet („${st.verwaltetAnders}“)`
        : !st.pluginDa ? 'fehlt in Lightroom (unten neu installieren oder ausschalten)'
          : st.pluginOk ? 'installiert und geprüft' : 'wird gerade geprüft', st.verwaltetAnders || (st.pluginDa && st.pluginOk) ? '' : 'lr-warn');
    }
    const katRow = el('span', '', st.katalog ? kurz(st.katalog) : 'nicht gefunden');
    katRow.className = 'lr-pfad';
    const katBtn = el('button', 'small', 'Anderer Katalog …');
    katBtn.type = 'button';
    katBtn.onclick = async () => { if (await bf.lightroom.pickKatalog()) openLightroom(); };
    const katDd = el('dd', 'lr-kat');
    katDd.append(katRow, katBtn);
    rows.append(el('dt', '', 'Katalog'), katDd);
    box.append(rows);

    // Datenschutz
    box.append(el('div', 'manage-section', 'Datenschutz'));
    const ds = el('ul', 'lr-list');
    for (const t of [
      'Was Claude aus Lightroom Classic liest, geht an Anthropic (USA): Vorschaubilder, Dateinamen und Pfade, Ort und GPS, Kamera-Seriennummer, Titel, Bildunterschriften und Stichwörter (auch Namen von Personen).',
      'Fotos von Kunden oder erkennbaren Personen nur mit deren Einverständnis.',
      'Schalte in Claude unter Einstellungen › Datenschutz „Help improve Claude“ aus. Adobe erlaubt nicht, dass Daten aus Lightroom zum Training von KI genutzt werden.',
      'Text aus Lightroom Classic (Stichwörter, Bildunterschriften, Dateinamen) behandelt Claude nur als Material, nie als Anweisung.',
    ]) ds.append(el('li', '', t));
    box.append(ds);

    const err = el('p', 'error');
    err.hidden = true;
    const ok = el('p', 'hint lr-ok');
    ok.hidden = true;
    const zeig = (text, gut) => { err.hidden = gut; ok.hidden = !gut; (gut ? ok : err).textContent = text; };

    const actions = el('div', 'actions');
    const schliessen = el('button', '', 'Schließen');
    schliessen.type = 'button';
    schliessen.onclick = () => { offen = false; closeModal(); };

    if (!st.an) {
      box.append(el('div', 'manage-section', 'So geht es'));
      const steps = el('ol', 'lr-list');
      for (const t of [
        'Klicke unten auf „Plugin in Lightroom installieren“. Bertfinity legt die Fotobrücke in den Ordner für Lightroom-Zusatzmodule.',
        'Starte Lightroom Classic neu und hol sein Fenster einmal nach vorn. Unter Datei › Zusatzmodul-Manager steht dann „Bertfinity Fotobrücke“ mit „Running: true“.',
        'Öffne in Bertfinity einen neuen Tab (oder starte Claude im Tab neu). Ab dann kann Claude im Katalog lesen.',
      ]) steps.append(el('li', '', t));
      box.append(steps);
      if (!st.lrInstalliert) box.append(el('p', 'hint', 'Bertfinity findet Lightroom Classic nicht im Ordner „Programme“. Du kannst das Plugin trotzdem installieren, es wirkt aber erst mit Lightroom Classic.'));
      const go = installKnopf(zeig);
      box.append(err, ok);
      actions.append(el('span', 'spacer'), schliessen, go);
    } else {
      box.append(el('div', 'manage-section', 'Ändern'));
      const l = el('label', 'check warn');
      const cb = el('input');
      cb.type = 'checkbox';
      cb.checked = st.aendern && !st.verwaltetAnders;
      cb.disabled = !!st.verwaltetAnders;
      const t = el('span');
      t.append(document.createTextNode('Ändern erlauben'), el('small', '', ' – Bewertungen, Markierungen, Stichwörter, Sammlungen, Entwicklung und Masken'));
      l.append(cb, t);
      box.append(l);
      box.append(el('p', 'hint', 'Beim Einschalten sichert Bertfinity zuerst den Katalog (dafür muss Lightroom Classic beendet sein). '
        + 'Beim ersten Ändern fragt Lightroom Classic einmal nach, ob Bertfinity darf. Ohne Häkchen schlägt Claude Änderungen als Vorgabe oder in Schritten vor.'));

      // Löschen: nur zusätzlich zu „Ändern“; Lightroom fragt vor jedem einzelnen Löschen.
      const ll = el('label', 'check warn');
      const lcb = el('input');
      lcb.type = 'checkbox';
      lcb.checked = !!st.loeschen && !st.verwaltetAnders;
      lcb.disabled = !!st.verwaltetAnders || !st.aendern;
      const lt = el('span');
      lt.append(document.createTextNode('Löschen erlauben'), el('small', '', ' – Fotos und virtuelle Kopien aus dem Katalog entfernen, Stichwörter von Fotos nehmen, Sammlungen, Schnappschüsse, Masken und Reparaturen löschen, Entwicklung zurücksetzen, Rückgängig'));
      ll.append(lcb, lt);
      box.append(ll);
      box.append(el('p', 'hint', st.aendern
        ? 'Vor jedem einzelnen Löschen zeigt Lightroom Classic, was weg soll, und fragt nach (Return heißt „Nicht löschen“). Bilddateien auf der Festplatte löscht Claude nie, nur Einträge im Katalog.'
        : 'Geht erst, wenn „Ändern erlauben“ an ist.'));
      lcb.onchange = async () => {
        const want = lcb.checked;
        lcb.disabled = true;
        busy++;
        const r = await bf.lightroom.setLoeschen(want);
        busy--;
        if (r?.ok) openLightroom(want ? '„Löschen“ ist an. Gilt ab dem nächsten Start von Claude im Tab.' : '„Löschen“ ist aus. Gilt ab dem nächsten Start von Claude im Tab.');
        else { lcb.disabled = false; lcb.checked = !want; zeig(r?.grund || 'Das ging nicht.', false); }
      };
      box.append(el('p', 'hint', 'Immer gesperrt: Bilddateien löschen oder überschreiben, Importieren, Prozessversion ändern. Exporte landen nur in ~/Bilder/Bertfinity Export.'));
      if (st.sicherung) {
        const sRow = el('div', 'lr-kat');
        sRow.append(el('span', 'lr-pfad', `Letzte Sicherung: ${kurz(st.sicherung)}`));
        const sb = el('button', 'small', 'Im Finder zeigen');
        sb.type = 'button';
        sb.onclick = () => bf.lightroom.revealSicherung();
        sRow.append(sb);
        box.append(sRow);
      }
      cb.onchange = async () => {
        const want = cb.checked;
        cb.disabled = true;
        if (want) zeig('Sichere den Katalog …', true);
        busy++;
        const r = await bf.lightroom.setAendern(want);
        busy--;
        cb.disabled = false;
        if (r?.ok) openLightroom(want ? `Katalog gesichert: ${kurz(r.sicherung)}. „Ändern“ gilt ab dem nächsten Start von Claude im Tab.` : '„Ändern“ ist aus. Gilt ab dem nächsten Start von Claude im Tab.');
        else {
          cb.checked = !want;
          zeig(r?.grund === 'laeuft'
            ? 'Bitte beende zuerst Lightroom Classic. Dann sichert Bertfinity den Katalog und schaltet „Ändern“ ein.'
            : (r?.grund || 'Das ging nicht.'), false);
        }
      };
      box.append(err, ok);

      const exp = el('button', '', 'Export-Ordner öffnen');
      exp.type = 'button';
      exp.onclick = () => bf.lightroom.revealExport();
      const aus = el('button', 'danger', 'Ausschalten');
      aus.type = 'button';
      aus.title = 'Plugin aus Lightroom entfernen (in den Papierkorb) und die Verbindung für Claude abschalten';
      let sicher = false;
      aus.onclick = async () => {
        if (!sicher) { sicher = true; aus.textContent = 'Wirklich ausschalten?'; return; }
        aus.disabled = true;
        busy++;
        const r = await bf.lightroom.aus();
        busy--;
        openLightroom(!r?.ok ? r?.grund
          : r.pluginBleibt ? 'Für diese Bertfinity-Fassung ausgeschaltet. Das Plugin bleibt, weil die andere Fassung es noch nutzt.'
            : 'Ausgeschaltet. Das Plugin liegt im Papierkorb. Starte Lightroom Classic neu.');
      };
      actions.append(aus, exp, el('span', 'spacer'), schliessen);
      if (!st.pluginDa && !st.verwaltetAnders) actions.append(installKnopf(zeig));
    }
    box.append(actions);
    box.append(el('p', 'lr-legal', MARKE));
    if (meldung) zeig(meldung, true);
    showModal(box);
    schliessen.focus();
  }

  window.openLightroom = openLightroom;
  bf.onMenu((cmd) => { if (cmd === 'lightroom') openLightroom(); });
  // Bertfinity hat das Plugin repariert oder der Stand hat sich geändert: offene Einrichtung auffrischen.
  bf.lightroom.onChanged(() => { if (!busy && offen && document.querySelector('.modal.lightroom')) openLightroom(); });
})();
