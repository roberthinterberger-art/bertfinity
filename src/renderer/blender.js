// Bertfinity – Einrichtung „Blender verbinden …“ (Menü „Bertfinity“).
// Laden, prüfen und einbauen macht main/blender.js. Nutzt aus work.js: el, showModal, closeModal;
// die Stile .lr-* gehören zu lightroom.js und werden hier mitbenutzt.
(() => {
  let offen = false;
  // Fenster noch da? Sonst würde die Meldung einen anderen Dialog verdrängen.
  const sichtbar = () => offen && !!document.querySelector('.modal.blender');
  let busy = false; // während einer Aktion nicht von außen neu zeichnen

  async function openBlender(meldung) {
    let st;
    try { st = await bf.blender.status(); } catch { return; }
    offen = true;
    const box = el('div', 'modal lightroom blender');
    box.setAttribute('aria-labelledby', 'blTitel');
    const h = el('h2', '', 'Blender verbinden');
    h.id = 'blTitel';
    box.append(h, el('p', 'lr-intro', 'Mit dem offiziellen Connector von Blender Lab arbeitet Claude in deinem offenen Blender, und du siehst zu. '
      + 'Für 3D-Bilder und Filme im Hintergrund braucht Claude ihn nicht, dafür reicht ein installiertes Blender.'));

    box.append(el('div', 'manage-section', 'Stand'));
    const rows = el('dl', 'lr-rows');
    const row = (k, v, cls) => rows.append(el('dt', '', k), el('dd', cls || '', v));
    row('Blender', !st.installiert ? 'nicht gefunden' : `gefunden (Version ${st.version || 'unbekannt'})${st.neuGenug ? '' : ', zu alt: nötig ist 5.1 oder neuer'}${st.laeuft ? ', läuft gerade' : ''}`,
      st.installiert && st.neuGenug ? '' : 'lr-warn');
    const kaputt = st.an && !st.passt;
    row('Connector', !st.an ? 'aus' : kaputt ? 'passt nicht mehr zu deinem Blender (unten neu einrichten)' : `an (Version ${st.connector})`, kaputt ? 'lr-warn' : '');
    box.append(rows);

    box.append(el('div', 'manage-section', 'Gut zu wissen'));
    const gut = el('ul', 'lr-list');
    for (const t of [
      'Claude kann über den Connector in Blender alles ausführen, was ein Blender-Skript kann, auch Dateien schreiben. Speichere deine Szene vorher.',
      'Solange Blender mit der Erweiterung offen ist, können auch andere Programme auf diesem Mac darüber Befehle schicken. Schließ Blender, wenn du es nicht brauchst.',
      'Was Claude in der Szene liest oder ansieht, geht an Anthropic (USA).',
      'Geplante Aufgaben dürfen den Connector nur nutzen, wenn du ihnen das Ändern von Dateien erlaubt hast und sie nicht im geschützten Modus laufen.',
    ]) gut.append(el('li', '', t));
    box.append(gut);

    box.append(el('div', 'manage-section', st.an ? 'Einmal in Blender' : 'So geht es'));
    const steps = el('ol', 'lr-list');
    for (const t of [
      ...(st.an ? [] : ['Beende Blender und klicke unten auf „Connector einrichten“. Bertfinity lädt ihn vom Blender-Projekt, prüft ihn und baut die Erweiterung ein (etwa 70 MB auf der Festplatte).']),
      'Öffne Blender und schalte unter Edit › Preferences › System „Allow Online Access“ ein. Ohne das startet die Erweiterung nicht. Starte Blender danach neu.',
      'Öffne in Bertfinity einen neuen Tab (oder starte Claude im Tab neu). Dann sagst du zum Beispiel: „Schau dir meine offene Blender-Szene an.“',
    ]) steps.append(el('li', '', t));
    box.append(steps);

    const err = el('p', 'error');
    err.hidden = true;
    const ok = el('p', 'hint lr-ok');
    ok.hidden = true;
    const zeig = (text, g) => { err.hidden = g; ok.hidden = !g; (g ? ok : err).textContent = text; };
    box.append(err, ok);

    const actions = el('div', 'actions');
    const knopf = (cls, text, fn) => { const b = el('button', cls, text); b.type = 'button'; b.onclick = () => fn(b); return b; };
    const schliessen = knopf('', 'Schließen', () => { offen = false; closeModal(); });
    if (st.an) {
      let sicher = false;
      actions.append(knopf('danger', 'Ausschalten', async (b) => {
        if (!sicher) { sicher = true; b.textContent = 'Wirklich ausschalten?'; return; }
        b.disabled = true;
        busy = true;
        const r = await bf.blender.aus();
        busy = false;
        if (!r?.ok) { b.disabled = false; zeig(r?.grund || 'Das ging nicht.', false); return; }
        if (sichtbar()) openBlender(r.erweiterungBleibt
          ? 'Ausgeschaltet, gilt ab dem nächsten Start von Claude im Tab. Die Erweiterung „MCP“ steckt noch in Blender: Entferne sie dort unter Preferences › Add-ons, oder schließ Blender.'
          : 'Ausgeschaltet, gilt ab dem nächsten Start von Claude im Tab. Der Connector liegt im Papierkorb, die Erweiterung ist aus Blender entfernt.');
      }));
    }
    if (st.installiert) { if (st.an) actions.append(knopf('', 'Blender öffnen', () => bf.blender.open())); }
    else actions.append(knopf('', 'Blender herunterladen (blender.org)', () => bf.blender.web()));
    actions.append(el('span', 'spacer'), schliessen);
    if (!st.an || kaputt) {
      const go = knopf('primary', kaputt ? 'Neu einrichten' : 'Connector einrichten', async (b) => {
        b.disabled = true;
        zeig('Lade und prüfe den Connector. Das kann ein, zwei Minuten dauern …', true);
        busy = true;
        const r = await bf.blender.install();
        busy = false;
        if (!r?.ok) { b.disabled = false; zeig(r?.grund || 'Das ging nicht.', false); return; }
        if (sichtbar()) openBlender('Eingerichtet. Jetzt noch die Schritte „Einmal in Blender“.');
      });
      go.disabled = !st.installiert || !st.neuGenug || st.busy;
      actions.append(go);
    }
    box.append(actions);
    box.append(el('p', 'lr-legal', 'Blender ist eine Marke der Blender Foundation. Der Connector stammt von Blender Lab (GPL-3.0-or-later) und wird unverändert von projects.blender.org geladen. Bertfinity gehört nicht zur Blender Foundation.'));
    if (meldung) zeig(meldung, true);
    showModal(box);
    schliessen.focus();
  }

  window.openBlender = openBlender;
  bf.onMenu((cmd) => { if (cmd === 'blender') openBlender(); });
  bf.blender.onChanged(() => { if (!busy && sichtbar()) openBlender(); });
})();
