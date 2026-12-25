// Bertfinity – „Schnittstelle für Kollegen …“ (Menü „Bertfinity“): an/aus, Reichweite, Personen, Auftragsliste, Vorschläge.
// Dazu ein ruhiges Zeichen im Hauptfenster (über „Stand merken“), nur solange für Kollegen offen ist oder etwas wartet.
// Farben: Grün = Kollegen kommen herein, Gelb = etwas Neues wartet auf dich, Rot = Fehler. „Aus“ und „Probe“ haben keine.
// Server, Schlüssel und Ablage macht main/schnittstelle.js. Nutzt aus work.js: el, showModal, closeModal, fmtDate;
// aus renderer.js: active, paste; aus avatars.js: tuerFor. Text von Kollegen kommt nur als textContent auf die Seite.
(() => {
  const TITEL = 'Schnittstelle für Kollegen';
  let box = null; // offener Dialog
  let st = null; // letzter Stand aus main
  let seite = 'zugang'; // zugang | auftraege | vorschlaege
  let schreibt = false; // offenes Eingabefeld in einer Liste: dann nicht neu zeichnen
  let ansicht = null; // eigene Ansicht statt der Reiter (Rückfrage, neuer Zugang): bleibt, bis sie geschlossen wird
  let alleZeigen = false;
  const sichtbar = () => !!box?.isConnected;
  const zustand = () => (!st.an ? 'aus' : !st.laeuft ? 'steht' : st.netz ? 'offen' : 'probe');

  const knopf = (cls, text, fn) => { const b = el('button', cls, text); b.type = 'button'; b.onclick = () => fn(b); return b; };
  const p = (text, cls = 'lr-intro') => el('p', cls, text);
  const liste = (zeilen, tag = 'ul') => { const u = el(tag, 'lr-list'); for (const z of zeilen) { const li = el('li'); li.append(z); u.append(li); } return u; };
  const reihe = (...k) => { const a = el('div', 'actions'); a.append(...k); return a; };
  const luft = () => el('span', 'spacer');
  // Gegen Fehlklicks wie „Wirklich ausschalten?“ bei Blender und Lightroom: Der zweite Klick zählt, ein Doppelklick nicht.
  const zweimal = (text, sicherText, fn) => {
    let seit = 0;
    return knopf('small', text, (b) => {
      if (!seit) {
        seit = Date.now();
        b.textContent = sicherText;
        b.classList.add('ss-sicher');
        setTimeout(() => { seit = 0; b.textContent = text; b.classList.remove('ss-sicher'); }, 6000);
      } else if (Date.now() - seit > 500) fn(b);
    });
  };
  const aufzaehlen = (l) => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} und ${l.at(-1)}`);
  // Wer kommt wirklich herein? Heißt der Mac im Netz anders als in den Zugängen, findet ihn niemand.
  const gueltig = () => (st.neuerName ? [] : st.personen.filter((x) => !x.gesperrt && !x.veraltet));
  const neueAuftraege = () => st.auftraege.filter((a) => a.stand === 'offen').length;

  function melde(text, gut = false) {
    const m = box?.querySelector('.ss-meldung');
    if (!m) return;
    m.hidden = !text;
    m.className = `ss-meldung ${gut ? 'hint lr-ok' : 'error'}`;
    m.textContent = text || '';
    if (text) m.scrollIntoView({ block: 'nearest' });
  }
  // Aktion ausführen, Fehler zeigen, danach neu laden. Das Ergebnis, wenn es geklappt hat, sonst null.
  async function tu(knopfEl, fn, gutText) {
    if (knopfEl) knopfEl.disabled = true;
    melde('');
    let r;
    try { r = await fn(); } catch (e) { r = { ok: false, grund: String(e.message || e) }; }
    if (knopfEl) knopfEl.disabled = false;
    if (!sichtbar()) return r?.ok ? r : null;
    if (!r?.ok) melde(r?.grund || 'Das ging nicht.'); else if (gutText) melde(gutText, true);
    await laden();
    return r?.ok ? r : null;
  }

  // ---------- Eigene Ansichten (Rückfragen, neuer Zugang) ----------
  function wechsle(titel, fuellen, zu) {
    ansicht = { zurueck: zu };
    melde('');
    box.classList.add('ss-eigen');
    box.querySelector('h2').textContent = titel;
    const k = box.querySelector('.ss-inhalt');
    k.replaceChildren();
    fuellen(k);
    box.scrollTop = 0;
    box.focus();
  }
  function zurueck() {
    ansicht = null;
    box.classList.remove('ss-eigen');
    box.querySelector('h2').textContent = TITEL;
    box.querySelector('.ss-inhalt').replaceChildren();
    zeichne();
  }
  // Rückfrage, die sagt, was passiert. fn liefert das Ergebnis aus main; danach geht es zurück oder mit weiter(r) weiter.
  function frage(titel, punkte, okText, fn, { gut, weiter, gefahr } = {}) {
    wechsle(titel, (k) => {
      const nein = knopf('', 'Abbrechen', zurueck);
      k.append(liste(punkte), reihe(luft(), nein, knopf(gefahr ? 'danger' : 'primary', okText, async (b) => {
        const r = await tu(b, fn);
        if (!r || !sichtbar()) return;
        if (weiter) weiter(r); else { zurueck(); if (gut) melde(gut, true); }
      })));
    }, zurueck);
  }

  // ---------- Reiter „Zugang“ ----------
  // Der Zustand steht über allen drei Reitern, immer an derselben Stelle.
  function zeichneStand(ziel) {
    const z = zustand();
    const drin = gueltig();
    const karte = el('div', 'ss-zustand');
    karte.dataset.z = z === 'offen' && !drin.length ? 'niemand' : z;
    const bild = el('div');
    bild.innerHTML = tuerFor(z === 'aus' ? 'zu' : z); // feste Zeichnung aus avatars.js, kein fremder Text
    const t = el('div', 'ss-ztext');
    const [titel, satz] = z === 'aus' ? ['Aus', 'Die Tür ist zu, Kollegen kommen nicht herein.']
      : z === 'probe' ? ['Probe: nur auf diesem Mac, Kollegen kommen noch nicht herein', st.netzWartet ? 'Bertfinity prüft gerade, ob dieser Mac noch im Büronetz ist. Dann geht es von selbst weiter.' : 'Du kannst schon Personen eintragen und ihnen den Zugang schicken.']
        : z === 'steht' ? ['Eingeschaltet, läuft aber gerade nicht', st.fehler || 'Einen Moment, sie startet.']
          : ['Für Kollegen im Büronetz offen', st.neuerName && st.personen.length ? 'Im Moment kommt trotzdem niemand herein: Dieser Mac heißt im Netz jetzt anders. Was hilft, steht unter „Zugang“.' : !drin.length ? 'Im Moment kommt trotzdem niemand herein: Keine Person hat einen gültigen Schlüssel.'
            : drin.length < 4 ? `${aufzaehlen(drin.map((x) => x.name))} ${drin.length === 1 ? 'kommt' : 'kommen'} herein, sonst niemand.` : `${drin.length} Personen kommen herein, sonst niemand.`];
    t.append(el('strong', '', titel), el('span', '', satz));
    if (z !== 'aus') {
      t.append(reihe(z === 'offen' ? knopf('', 'Wieder zusperren', (b) => tu(b, () => bf.schnittstelle.setNetz(false)))
        : z === 'probe' ? knopf('primary', 'Für Kollegen öffnen …', frageNetz) : knopf('primary', 'Noch einmal versuchen', (b) => tu(b, () => bf.schnittstelle.setAn(true))),
      luft(), knopf('ss-leise', 'Ausschalten', (b) => tu(b, () => bf.schnittstelle.setAn(false)))));
    }
    karte.append(bild.firstElementChild, t);
    ziel.replaceChildren(karte);
  }
  // Was nicht stimmt und was dagegen hilft
  function zeichneProbleme(ziel) {
    if (st.netzHinweis) ziel.append(p(st.netzHinweis, 'ss-achtung'));
    if (st.fehler && zustand() !== 'steht') ziel.append(p(st.fehler, 'error'));
    if (st.neuerName && st.personen.length) ziel.append(p(`Dieser Mac heißt im Netz jetzt „${st.neuerName}“, die Zugänge der Kollegen suchen aber „${st.name}“. Benenne den Mac wieder um (Systemeinstellungen > Allgemein > Teilen, „Lokaler Hostname“) oder stell alle Zugänge neu aus.`, 'error'));
    if (st.an && st.personen.length && (st.neuerName || !st.zertifikat)) {
      ziel.append(reihe(knopf('', 'Zugänge neu ausstellen …', () => frage('Alle Zugänge neu ausstellen?', ['Bertfinity legt eine neue Verschlüsselung an.', 'Alle bisherigen Zugänge gelten danach nicht mehr. Jede Person braucht einen neuen Schlüssel und muss die Einrichtung wiederholen.'],
        'Zugänge neu ausstellen', () => bf.schnittstelle.zertNeu(), { gut: 'Neu ausgestellt. Klick jetzt bei jeder Person auf „Schlüssel erneuern …“.' }))));
    }
  }

  const TEILE = [
    ['kunden', 'Kunden', 'alle Marken und die Namen der Dateien, nicht die Dateien selbst'],
    ['handbuch', 'Handbuch und Themen', 'dort stehen auch deine persönlichen Vorlieben'],
    ['notizen', 'Notizen der Agenten', 'Arbeitsnotizen deines Teams, auch aus Kundenaufträgen'],
  ];
  function zeichneTeile(ziel) {
    ziel.append(el('div', 'manage-section', 'Was dürfen Kollegen lesen?'));
    const g = el('div', 'ss-teile');
    for (const [id, name, info] of TEILE) {
      const l = el('label', 'check');
      const c = el('input');
      c.type = 'checkbox';
      c.checked = st.teile[id];
      c.onchange = () => tu(c, () => bf.schnittstelle.setTeil(id, c.checked));
      const t = el('span', '', name);
      t.append(el('small', '', info));
      l.append(c, t);
      g.append(l);
    }
    ziel.append(g);
  }

  function zeichnePersonen(ziel) {
    if (!st.personen.length && !st.an) return;
    ziel.append(el('div', 'manage-section', 'Personen'));
    if (!st.personen.length) ziel.append(p('Noch niemand. Trag hier einen Namen ein, dann bekommst du den Zugang für diese Person.', 'hint'));
    for (const x of st.personen) {
      const r = el('div', 'ss-zeile ss-person');
      const t = el('div', 'mr-text');
      const zeitText = (z) => new Date(z).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
      t.append(el('span', 'mr-name', x.name), el('span', 'mr-desc', x.gesperrt ? 'gesperrt, kommt nicht herein' : x.veraltet ? 'kommt nicht herein: Die Zugänge wurden neu ausgestellt, der alte Schlüssel gilt nicht mehr'
        : `${x.seit ? `Schlüssel vom ${new Date(x.seit).toLocaleDateString('de-DE')}` : 'hat Zugang'}${x.aktiv ? `, zuletzt da um ${zeitText(x.aktiv)}` : ''}`));
      r.append(t);
      const zeig = (e) => zeigeZugang(e.zugang);
      if (x.gesperrt) {
        if (st.port) r.append(knopf('small', 'Wieder zulassen …', () => frage(`${x.name} wieder zulassen?`, [`${x.name} bekommt einen neuen Schlüssel, der alte bleibt ungültig.`, 'Du siehst ihn gleich, zum Kopieren und Verschicken.'], 'Wieder zulassen', () => bf.schnittstelle.personSchluessel(x.id), { weiter: zeig })));
        r.append(zweimal('Entfernen', 'Wirklich entfernen?', (b) => tu(b, () => bf.schnittstelle.personEntfernen(x.id), `${x.name} ist entfernt.`)));
      } else {
        if (st.port) r.append(knopf('small', 'Schlüssel erneuern …', () => frage(`Schlüssel für ${x.name} erneuern?`, ['Der alte Schlüssel gilt dann sofort nicht mehr.', `${x.name} muss die Einrichtung mit dem neuen Schlüssel wiederholen.`, 'Sinnvoll, wenn der Schlüssel verloren ging oder in falsche Hände kam.'], 'Schlüssel erneuern', () => bf.schnittstelle.personSchluessel(x.id), { weiter: zeig })));
        r.append(knopf('small', 'Sperren …', () => frage(`${x.name} sperren?`, [`${x.name} kommt sofort nicht mehr herein.`, 'Schon abgelegte Aufträge und Vorschläge bleiben in der Liste.', 'Du kannst die Person später wieder zulassen, dann mit neuem Schlüssel.'], 'Sperren', () => bf.schnittstelle.personSperren(x.id), { gefahr: true, gut: `${x.name} ist gesperrt.` })));
      }
      ziel.append(r);
    }
  }

  function frageNetz() {
    const wer = gueltig().map((x) => x.name);
    const was = TEILE.filter(([id]) => st.teile[id]).map(([, name]) => name);
    frage('Für Kollegen im Büronetz öffnen?', [
      `Herein ${wer.length === 1 ? 'kommt' : 'kommen'}: ${wer.length ? aufzaehlen(wer) : 'noch niemand, du hast noch keiner Person einen gültigen Schlüssel gegeben'}.`,
      `Lesen dürfen sie: ${was.length ? aufzaehlen(was) : 'nichts, sie sehen nur die Auftragsliste'}.`,
      'Andere Geräte in diesem Netz (Kabel oder WLAN) können diesen Mac dann ansprechen. Lesen und Aufträge ablegen kann aber nur, wer von dir einen Zugang hat.',
      'Die Verbindung ist verschlüsselt. Aus dem Internet lässt Bertfinity niemanden herein.',
      'Mach das nur im Büro, nicht in einem fremden WLAN. Bertfinity merkt sich das Netz: Ist dieser Mac später in einem anderen, macht es von selbst wieder zu.',
      'Fragt macOS, ob Bertfinity eingehende Verbindungen annehmen darf, klick auf „Erlauben“.',
      'Noch in Erprobung: Mit mehreren Macs im Büronetz und mit Cursor ist das noch nicht getestet.',
    ], 'Für Kollegen öffnen', () => bf.schnittstelle.setNetz(true));
  }

  function zeigeZugang(z) {
    const kopiert = { text: false, schluessel: false };
    let programm = 'claude';
    const zu = () => {
      const fehlt = [!kopiert.text && 'die Einrichtung', !kopiert.schluessel && 'den Schlüssel'].filter(Boolean);
      const f = box.querySelector('.ss-ende');
      if (!fehlt.length || f.dataset.gefragt) { zurueck(); return; }
      f.dataset.gefragt = '1';
      f.replaceChildren(p(`Du hast ${fehlt.join(' und ')} noch nicht kopiert. Den Schlüssel zeigt Bertfinity nach dem Schließen nie wieder.`, 'ss-achtung'), reihe(luft(), knopf('', 'Ohne Kopieren schließen', zurueck), knopf('primary', 'Zurück zum Kopieren', ende)));
      f.scrollIntoView({ block: 'nearest' });
      f.querySelector('.primary').focus();
    };
    const ende = () => { const f = box.querySelector('.ss-ende'); delete f.dataset.gefragt; f.replaceChildren(reihe(luft(), knopf('', 'Fertig', zu))); };
    const kopierKnopf = (text, was, holen) => knopf('primary', text, async (b) => {
      const r = await bf.schnittstelle.kopieren(holen()).catch(() => null);
      if (!r?.ok) { melde('Kopieren ging nicht.'); return; }
      melde('');
      if (was) kopiert[was] = true;
      b.textContent = 'Kopiert';
      setTimeout(() => { if (b.isConnected) b.textContent = text; }, 2000);
    });
    wechsle(`Zugang für ${z.name}`, (k) => {
      if (!st.netz) k.append(p(`Kollegen kommen noch nicht herein. ${z.name} kann alles schon einrichten, benutzen geht erst, wenn du „Für Kollegen öffnen …“ geklickt hast.`, 'ss-achtung'));
      const wahl = el('div', 'seg');
      const zeichnen = () => {
        wahl.replaceChildren(...[['claude', 'Claude Code'], ['cursor', 'Cursor']].map(([id, name]) => {
          const b = knopf(programm === id ? 'on' : '', name, () => { programm = id; zeichnen(); wahl.querySelector('.on').focus(); });
          b.setAttribute('aria-pressed', String(programm === id));
          return b;
        }));
        const name = programm === 'claude' ? 'Claude Code' : 'Cursor';
        schritte.replaceChildren(...liste([
          'Das Programm „Terminal“ öffnen, die Einrichtung einfügen und Enter drücken.',
          'Das Terminal fragt nach dem Schlüssel: einfügen und Enter drücken. Man sieht dabei nichts.',
          programm === 'claude' ? 'Claude Code neu starten und zur Probe fragen: „Welche Kunden gibt es in Bertfinity?“' : 'Cursor neu starten und zur Probe fragen: „Welche Kunden gibt es in Bertfinity?“ Sind dort schon andere Verbindungen eingetragen, sagt das Terminal, was noch fehlt.',
        ], 'ol').children);
        extra.replaceChildren();
        if (programm === 'cursor') {
          const b = kopierKnopf('Eintrag für mcp.json kopieren', '', () => z.cursorJson);
          b.className = 'small';
          extra.append(p('Nur falls das Terminal danach fragt:', 'hint'), b);
        }
        wahl.setAttribute('aria-label', `Programm: ${name}`);
      };
      const schritte = el('ol', 'lr-list');
      const extra = el('div', 'ss-extra');
      const paar = el('div', 'ss-paar');
      for (const [titel, info, b] of [
        ['Einrichtung', 'Enthält nichts Geheimes.', kopierKnopf('Einrichtung kopieren', 'text', () => z[programm])],
        ['Schlüssel', `Nur für ${z.name}, nicht in eine Gruppe schicken. Bertfinity zeigt ihn nur jetzt.`, kopierKnopf('Schlüssel kopieren', 'schluessel', () => z.schluessel)],
      ]) {
        const c = el('div', 'ss-karte');
        c.append(el('strong', '', titel), p(info, 'hint'), reihe(b));
        paar.append(c);
      }
      k.append(p(`Welches Programm benutzt ${z.name}?`), wahl, p(`Schick ${z.name} beides, am besten in zwei Nachrichten, zuerst die Einrichtung:`), paar, el('div', 'manage-section', `So geht es bei ${z.name} (nur am Mac)`), schritte, extra, el('div', 'ss-ende'));
      zeichnen();
      ende();
    }, zu);
  }

  // ---------- Reiter „Aufträge“ ----------
  const istErledigt = (a) => a.stand !== 'offen' && a.stand !== 'in Arbeit';
  function zeichneAuftraege(ziel) {
    ziel.append(p('Was Kollegen abgelegt haben. Nichts davon startet von selbst.', 'hint'));
    const gruppen = [['Neu', st.auftraege.filter((a) => a.stand === 'offen')], ['In Arbeit', st.auftraege.filter((a) => a.stand === 'in Arbeit')]].filter(([, l]) => l.length);
    if (!gruppen.length) ziel.append(p(st.erledigt ? 'Gerade wartet nichts.' : 'Noch keine Aufträge.', 'pop-empty'));
    for (const [name, l] of gruppen) ziel.append(el('div', 'manage-section', `${name}: ${l.length}`), ...l.map(auftragZeile));
    if (!st.archiv) return;
    const act = reihe(knopf('small', alleZeigen ? 'Erledigte ausblenden' : `Erledigte zeigen (${st.erledigt})`, () => { alleZeigen = !alleZeigen; zeichne(); }), luft(),
      knopf('small', 'Erledigte in den Papierkorb …', () => frage('Erledigte in den Papierkorb legen?', ['Alle fertigen und zurückgezogenen Aufträge und alle schon entschiedenen Vorschläge kommen in den Papierkorb.', 'Kollegen können die Ergebnisse dieser Aufträge danach nicht mehr nachlesen.', 'Offenes bleibt. Fertige Dateien auf eurem Laufwerk werden nicht angefasst.'], 'In den Papierkorb', () => bf.schnittstelle.aufraeumen(), { gefahr: true, gut: 'Aufgeräumt.' })));
    if (!st.erledigt) act.firstChild.remove();
    ziel.append(act);
    if (!alleZeigen) return;
    const alt = st.auftraege.filter(istErledigt);
    for (const a of alt) ziel.append(auftragZeile(a));
    if (st.erledigt > alt.length) ziel.append(p(`Das sind die neuesten ${alt.length}.`, 'hint'));
  }
  const offeneZeilen = new Set(); // aufgeklappte Aufträge überstehen ein Neuzeichnen
  const ganze = new Map(); // id -> { fassung, auftrag }: der ganze Text, erst beim Aufklappen geholt
  const fassung = (a) => `${a.stand}|${a.meldungen}|${a.bearbeiter?.id || ''}`;
  function auftragZeile(a) {
    const d = el('details', 'ss-zeile ss-auftrag');
    const s = el('summary');
    const t = el('span', 'mr-text');
    t.append(el('span', 'mr-name', a.titel), el('span', 'mr-desc', `von ${a.von.name}, ${fmtDate(a.angelegt)}${a.kunde ? `, Kunde: ${a.kunde}` : ''}`));
    const ich = a.bearbeiter?.id === st.buero;
    s.append(t, el('span', 'ss-stand', a.stand === 'in Arbeit' ? `bei ${ich ? 'dir' : a.bearbeiter?.name || ''}` : a.stand === 'offen' ? '' : a.stand));
    const inhalt = el('div', 'ss-ganz');
    d.append(s, inhalt);
    const zeig = (g) => {
      inhalt.replaceChildren(el('div', 'ss-text', g.text));
      for (const m of g.meldungen) {
        const e = el('div', 'ss-antwort');
        e.append(el('span', 'mr-desc', `${m.von.name}, ${fmtDate(m.zeit)}: ${m.stand}`), el('div', 'ss-text', m.text));
        if (m.ablageort) e.append(el('div', 'ss-ort', `Liegt hier: ${m.ablageort}`));
        inhalt.append(e);
      }
    };
    const holen = async () => {
      const da = ganze.get(a.id);
      if (da) zeig(da.auftrag);
      if (da?.fassung === fassung(a)) return;
      const r = await bf.schnittstelle.auftragLesen(a.id).catch(() => null);
      if (!r?.ok) { inhalt.replaceChildren(p(r?.grund || 'Das ging nicht.', 'error')); return; }
      ganze.set(a.id, { fassung: fassung(a), auftrag: r.auftrag });
      zeig(r.auftrag);
    };
    d.ontoggle = () => { if (d.open) { offeneZeilen.add(a.id); holen(); } else offeneZeilen.delete(a.id); };
    if (offeneZeilen.has(a.id)) { d.open = true; const da = ganze.get(a.id); if (da) zeig(da.auftrag); }

    const act = reihe();
    act.classList.add('ss-akt');
    const tun = (aktion, text) => () => bf.schnittstelle.auftrag(a.id, aktion, text);
    if (!istErledigt(a)) act.append(knopf('small', 'In Claude öffnen', (b) => inClaude(b, a)));
    if (a.stand === 'offen') act.append(knopf('small', 'Ich mache das', (b) => tu(b, tun('uebernehmen'))));
    if (ich && a.stand === 'in Arbeit') act.append(knopf('small', 'Fertig melden …', () => fertigFeld(d, act, a)));
    if (a.stand === 'in Arbeit') {
      act.append(knopf('small', ich ? 'Zurückgeben …' : `${a.bearbeiter?.name || 'Der Person'} abnehmen …`, () => frage(ich ? 'Auftrag zurückgeben?' : `${a.bearbeiter?.name || 'Der Person'} den Auftrag abnehmen?`,
        ['Der Auftrag ist danach wieder neu, und jeder mit Zugang kann ihn übernehmen.', ich ? 'Du bist dann nicht mehr eingetragen.' : `${a.bearbeiter?.name || 'Die Person'} kann dazu nichts mehr melden und bekommt keine Nachricht. Sprich dich vorher ab.`], ich ? 'Zurückgeben' : 'Abnehmen', tun('freigeben'))));
    }
    act.append(luft(), knopf('small danger', 'Löschen …', () => frage('Auftrag löschen?', [`„${a.titel}“ kommt mit allen Meldungen in den Papierkorb.`, 'Er verschwindet bei allen aus der Liste. Niemand bekommt eine Nachricht.'], 'In den Papierkorb', tun('loeschen'), { gefahr: true })));
    d.append(act);
    return d;
  }
  function fertigFeld(d, act, a) {
    schreibt = true;
    act.hidden = true;
    const w = el('div', 'ss-fertig');
    const f = el('textarea');
    f.rows = 3;
    f.placeholder = 'Was ist fertig, und wo liegen die Dateien?';
    f.setAttribute('aria-label', 'Ergebnis');
    const weg = () => { schreibt = false; w.remove(); act.hidden = false; };
    w.append(f, reihe(luft(), knopf('small', 'Abbrechen', () => { weg(); melde(''); laden(); }), knopf('small primary', 'Fertig melden', async (b) => {
      if (!f.value.trim()) { melde('Bitte kurz schreiben, was fertig ist.'); return; }
      b.disabled = true;
      const r = await bf.schnittstelle.auftrag(a.id, 'fertig', f.value).catch((e) => ({ ok: false, grund: String(e.message || e) }));
      b.disabled = false;
      if (!r?.ok) { melde(r?.grund || 'Das ging nicht.'); return; } // Text bleibt stehen
      weg();
      melde('Fertig gemeldet.', true);
      laden();
    })));
    d.append(w);
    f.focus();
  }
  // Text nur ins Eingabefeld setzen, nie absenden. Gekennzeichnet hat ihn main. Nur wenn im Tab vorn wirklich Claude
  // läuft (main/vordergrund.js): In der Befehlszeile oder in einem anderen Programm hätte Text von Kollegen nichts
  // verloren. Geprüft wird direkt vor dem Einfügen, im Zweifel wird nichts eingefügt.
  const KEIN_CLAUDE = 'Im Tab vorn läuft gerade kein Claude, darum wurde nichts eingefügt. Schließ dieses Fenster, öffne links ein Projekt oder starte Claude im Tab, und klick dann noch einmal auf „In Claude öffnen“.';
  const CLAUDE_FRAGT = 'Claude wartet im Tab vorn gerade auf eine Antwort von dir, darum wurde nichts eingefügt. Schließ dieses Fenster, beantworte die Frage und klick dann noch einmal auf „In Claude öffnen“.';
  async function inClaude(b, a) {
    b.disabled = true;
    const r = await bf.schnittstelle.auftragText(a.id).catch(() => null);
    const tab = active;
    let bereit = false;
    if (r?.ok && tab?.ptyId && !tab.game && tab.claudeRunning) { try { bereit = await bf.pty.istClaude(tab.ptyId) === true; } catch { /* dann lieber nicht */ } }
    b.disabled = false;
    if (!sichtbar()) return;
    if (!r?.ok) { melde(r?.grund || 'Das ging nicht.'); return; }
    if (!bereit || tab !== active || !tab.claudeRunning) { melde(KEIN_CLAUDE); return; }
    if (tab.claudeState === 'waiting' || tab.asking) { melde(CLAUDE_FRAGT); return; }
    schliesse();
    paste(r.text);
  }

  // ---------- Reiter „Vorschläge“ ----------
  function zeichneVorschlaege(ziel) {
    ziel.append(p('Kollegen schlagen Regeln für dein Agentur-Wissen vor. Erst wenn du eine einträgst, halten sich Claude und die Agenten daran.', 'hint'));
    if (!st.vorschlaege.length) ziel.append(p('Keine Vorschläge.', 'pop-empty'));
    else ziel.append(el('div', 'manage-section', `Neu: ${st.vorschlaege.length}`));
    for (const v of st.vorschlaege) {
      const r = el('div', 'ss-zeile ss-vorschlag');
      r.append(el('div', 'ss-text ss-voll', v.text), el('div', 'mr-desc', `von ${v.von.name}, für ${v.ziel === 'notiz' ? `die Notizen von ${v.label}` : 'das Handbuch'}`),
        reihe(luft(), zweimal('Verwerfen', 'Wirklich verwerfen?', (b) => tu(b, () => bf.schnittstelle.vorschlag(v.id, false), 'Verworfen.')),
          zweimal('Ins Wissen eintragen', 'Wirklich eintragen?', (b) => tu(b, () => bf.schnittstelle.vorschlag(v.id, true), 'Eingetragen.'))));
      ziel.append(r);
    }
  }

  // ---------- Dialog ----------
  function zeichne() {
    if (!sichtbar() || ansicht || schreibt) return;
    zeichneStand(box.querySelector('.ss-oben-fest'));
    const neu = neueAuftraege();
    box.querySelector('.ss-reiter').replaceChildren(...[['zugang', 'Zugang'], ['auftraege', `Aufträge${neu ? `: ${neu} neu` : ''}`], ['vorschlaege', `Vorschläge${st.vorschlaege.length ? `: ${st.vorschlaege.length} neu` : ''}`]].map(([id, text]) => {
      const b = knopf(seite === id ? 'on' : '', text, () => { seite = id; melde(''); zeichne(); box.querySelector('.ss-reiter .on')?.focus(); });
      b.setAttribute('aria-pressed', String(seite === id));
      return b;
    }));
    const k = box.querySelector('.ss-inhalt');
    if (seite !== 'zugang') { const n = el('div', 'ss-teil'); (seite === 'auftraege' ? zeichneAuftraege : zeichneVorschlaege)(n); k.replaceChildren(n); return; }
    // Das Namensfeld und „Gut zu wissen“ bleiben beim Neuzeichnen stehen, nur was drumherum steht, wird ersetzt.
    if (!k.querySelector('.ss-oben')) {
      const neuePerson = el('form', 'ss-neu');
      const f = el('input');
      f.placeholder = 'Name, zum Beispiel Anna';
      f.maxLength = 60;
      f.setAttribute('aria-label', 'Name der Person');
      const b = el('button', 'small', 'Person hinzufügen');
      neuePerson.onsubmit = async (e) => { e.preventDefault(); const r = await tu(b, () => bf.schnittstelle.personNeu(f.value)); if (r?.zugang && sichtbar()) zeigeZugang(r.zugang); };
      neuePerson.append(f, b);
      const gut = el('details', 'ss-gut');
      gut.append(el('summary', '', 'Gut zu wissen'), liste([
        'Bertfinity muss offen und dieser Mac wach sein. Schließt du Bertfinity, kommt niemand mehr herein; beim nächsten Öffnen läuft es weiter wie zuvor.',
        'Kollegen arbeiten mit ihrem eigenen Claude oder Cursor. Dein Claude wird dabei nie benutzt.',
        'Was Kollegen lesen, geht an den Anbieter ihres Programms (bei Claude an Anthropic, USA).',
        'Dein Wissen ändern können sie nicht, nur Lehren vorschlagen.',
      ]));
      gut.lastChild.append(el('li', 'ss-macname'));
      k.replaceChildren(el('div', 'ss-teil ss-oben'), el('div', 'ss-teil ss-leute'), neuePerson, el('div', 'ss-teil ss-unten'), gut);
    }
    const oben = el('div', 'ss-teil ss-oben');
    const leute = el('div', 'ss-teil ss-leute');
    const unten = el('div', 'ss-teil ss-unten');
    zeichneProbleme(oben);
    if (!st.an) {
      oben.append(p('Kollegen lesen mit ihrem eigenen Claude Code oder Cursor dein Agentur-Wissen und legen dir Aufträge in eine Liste.'));
      zeichneTeile(oben);
      oben.append(reihe(knopf('primary', 'Probe starten', (b) => tu(b, () => bf.schnittstelle.setAn(true)))), p('Zuerst nur auf diesem Mac. Für Kollegen öffnest du danach mit einem eigenen Klick.', 'hint'));
    } else zeichneTeile(unten);
    zeichnePersonen(leute);
    for (const n of [oben, leute, unten]) k.querySelector(`.${n.className.split(' ')[1]}`).replaceWith(n);
    k.querySelector('.ss-neu').hidden = !st.an || !st.port;
    const mac = k.querySelector('.ss-macname');
    mac.hidden = !st.name;
    mac.replaceChildren('Dieser Mac heißt im Netz ', el('span', 'ss-ganzwort', `${st.name}.local`), '.');
  }
  let ladeNr = 0;
  async function laden() {
    const nr = ++ladeNr;
    let neu;
    try { neu = await bf.schnittstelle.status(); } catch { return; }
    if (nr !== ladeNr) return; // eine neuere Abfrage ist unterwegs
    st = neu;
    zeichneHinweis();
    zeichne();
  }
  function schliesse() { ansicht = null; schreibt = false; box = null; closeModal(); }

  async function openSchnittstelle(reiter) {
    try { st = await bf.schnittstelle.status(); } catch { return; }
    seite = ['zugang', 'auftraege', 'vorschlaege'].includes(reiter) ? reiter : 'zugang';
    ansicht = null;
    schreibt = false;
    alleZeigen = false;
    ganze.clear();
    offeneZeilen.clear();
    box = el('div', 'modal lightroom schnittstelle');
    box.setAttribute('aria-labelledby', 'ssTitel');
    box.tabIndex = -1; // bekommt beim Öffnen den Fokus: kein Rahmen um einen Knopf, Tab geht zum ersten
    const h = el('h2', '', TITEL);
    h.id = 'ssTitel';
    const m = el('p', 'ss-meldung error');
    m.hidden = true;
    m.setAttribute('role', 'status');
    const zu = knopf('', 'Schließen', schliesse);
    const fuss = reihe(luft(), zu);
    fuss.classList.add('ss-fuss');
    box.append(h, el('div', 'ss-oben-fest'), el('div', 'seg ss-reiter'), el('div', 'ss-inhalt'), m, fuss);
    // Escape oder Klick daneben: aus einer eigenen Ansicht zurück, einen angefangenen Text nicht verwerfen.
    box.onDismiss = () => { if (ansicht) ansicht.zurueck(); else if (schreibt) melde('Du schreibst gerade eine Meldung. Schick sie ab oder klick auf „Abbrechen“.'); else schliesse(); };
    showModal(box);
    zeichne();
    box.focus();
  }

  // ---------- Ruhiges Zeichen im Hauptfenster ----------
  // Es gibt es nur, solange für Kollegen offen ist oder etwas wartet. Ausgeschaltet steht nichts davon auf der Seite.
  function zeichneHinweis() {
    const vor = document.getElementById('memoryBtn');
    let b = document.getElementById('ssHinweis');
    const z = zustand();
    const auftraege = st.an ? neueAuftraege() : 0;
    const lehren = st.an ? st.vorschlaege.length : 0;
    const neu = auftraege + lehren;
    const gestoert = z === 'steht' && !!st.fehler;
    const zu = z === 'probe' && !!st.netzHinweis;
    if (!vor || !(z === 'offen' || neu || gestoert || zu)) { b?.remove(); return; }
    if (!b) {
      b = el('button', 'memory-btn small-btn ss-hinweis');
      b.id = 'ssHinweis';
      b.type = 'button';
      b.append(el('span', 'ss-punkt'), el('span', 'ss-hinweis-text'), el('span', 'ss-neuzahl'));
      vor.before(b);
    }
    b.dataset.z = gestoert ? 'steht' : z === 'offen' && gueltig().length ? 'offen' : 'ruhig';
    const [, text, zahl] = b.children;
    text.textContent = gestoert ? 'Kollegen: gestört' : z === 'offen' ? 'Kollegen: offen' : zu ? 'Kollegen: zu' : 'Von Kollegen';
    zahl.textContent = neu ? `${neu} neu` : '';
    b.title = [gestoert ? st.fehler : z === 'offen' ? 'Für Kollegen im Büronetz offen.' : zu ? st.netzHinweis : '', auftraege && `${auftraege} ${auftraege === 1 ? 'neuer Auftrag' : 'neue Aufträge'}.`, lehren && `${lehren} ${lehren === 1 ? 'neuer Vorschlag' : 'neue Vorschläge'}.`].filter(Boolean).join(' ');
    b.onclick = () => openSchnittstelle(gestoert || zu || !neu ? 'zugang' : auftraege ? 'auftraege' : 'vorschlaege');
  }

  window.openSchnittstelle = openSchnittstelle;
  bf.onMenu((cmd) => { if (cmd === 'schnittstelle') openSchnittstelle(); });
  bf.schnittstelle.onChanged(() => laden());
  laden();
})();
