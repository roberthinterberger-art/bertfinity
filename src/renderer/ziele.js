// Bertfinity – Ziele-Graph eines Projekts (Knopf „Ziele“ beim Projekt, Skill bertfinity:ziele).
// Liest <Projekt>/.bertfinity/ziele.json über main (dateien.js, ziele:read: nur im Projektordner des
// Tabs) und zeigt die Ziele als drehbaren 3D-Graphen (3d-force-graph, MIT, src/renderer/vendor).
// Die Bibliothek (1,5 MB) wird erst beim ersten Öffnen geladen.
// Zustand je Ziel rechnet Bertfinity selbst aus (wie matters.global): erledigt = alle Bedingungen
// erfüllt und alles, was es braucht, erledigt; machbar = offen, aber alles, was es braucht, erledigt;
// wartet = etwas, das es braucht, ist offen (oder es hängt in einem Kreis).
// Der Inhalt der Datei schreibt Claude, kann also aus Webseiten oder Kundendateien stammen: alles
// nur als Text (textContent), im Tooltip nur maskiert.
// Nutzt aus work.js: el, showModal, closeModal; aus renderer.js: active, pasteToClaude.
(() => {
  const LIB = 'vendor/3d-force-graph.min.js';
  const MAX_ZIELE = 1000;
  const FARBE = { erledigt: '#5c5f66', machbar: '#3ddc84', wartet: '#ffb347' };
  const NAME = { erledigt: 'erledigt', machbar: 'jetzt machbar', wartet: 'wartet' };
  // Gruppenfarben: Bertfinity-Palette ohne Rot (Rot heißt hier nur „Fehler“).
  const GRUPPEN = ['#6aa6ff', '#ff7eb6', '#ffd166', '#5fd7d7', '#b5dd4a', '#c792ea', '#ff9f43', '#2a9d8f', '#d64fc4', '#c4c8d0', '#7b7fe8', '#a8754a'];
  let libPromise = null;
  let lauf = null; // { graph, timer, tab, mtime, ... } solange der Dialog offen ist
  let mappen = new Map(); // Auftragsmappen dieses Macs (Name → { name, status, projekt }), beim Öffnen gelesen

  function ladeLib() {
    if (window.ForceGraph3D) return Promise.resolve();
    if (!libPromise) {
      libPromise = new Promise((ok, fail) => {
        const s = document.createElement('script');
        s.src = LIB;
        s.onload = () => (window.ForceGraph3D ? ok() : fail(new Error('leer')));
        s.onerror = () => { libPromise = null; fail(new Error('laden')); };
        document.head.append(s);
      });
    }
    return libPromise;
  }

  const txt = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max) : '');
  const ID = /^[a-z0-9][a-z0-9-]{0,79}$/;

  // ziele.json prüfen und in eine saubere Form bringen. Gibt { ziele, fehler } zurück.
  function lies(text) {
    let raw;
    try { raw = JSON.parse(text); } catch { return { fehler: 'Die Datei ziele.json ist kein gültiges JSON. Bitte Claude, sie zu reparieren.' }; }
    const liste = Array.isArray(raw?.ziele) ? raw.ziele : null;
    if (!liste) return { fehler: 'In ziele.json fehlt die Liste „ziele“.' };
    const ziele = new Map();
    for (const z of liste.slice(0, MAX_ZIELE)) {
      const id = typeof z?.id === 'string' && ID.test(z.id) ? z.id : null;
      if (!id || ziele.has(id)) continue;
      const bed = (Array.isArray(z.bedingungen) ? z.bedingungen : []).slice(0, 20)
        .map((b) => ({ text: txt(b?.text, 200), erledigt: b?.erledigt === true }))
        .filter((b) => b.text);
      ziele.set(id, {
        id,
        titel: txt(z.titel, 120) || id,
        gruppe: txt(z.gruppe, 40),
        notiz: txt(z.notiz, 200),
        auftrag: typeof z.auftrag === 'string' && /^[a-z0-9][a-z0-9-]*\.md$/.test(z.auftrag) ? z.auftrag : '',
        bedingungen: bed,
        braucht: (Array.isArray(z.braucht) ? z.braucht : []).filter((b) => typeof b === 'string' && ID.test(b)).slice(0, 50),
      });
    }
    for (const z of ziele.values()) z.braucht = [...new Set(z.braucht.filter((b) => b !== z.id && ziele.has(b)))];
    return { ziele, projekt: txt(raw.projekt, 80), zuViele: liste.length > MAX_ZIELE };
  }

  // Zustände ausrechnen; Ziele in einem Kreis gelten als „wartet“.
  function zustaende(ziele) {
    const st = new Map();
    const inArbeit = new Set();
    const eigen = (z) => z.bedingungen.length > 0 && z.bedingungen.every((b) => b.erledigt);
    const fertig = (id) => {
      if (st.has(id)) return st.get(id) === 'erledigt';
      if (inArbeit.has(id)) return false; // Kreis
      inArbeit.add(id);
      const z = ziele.get(id);
      const vorher = z.braucht.map(fertig).every(Boolean);
      inArbeit.delete(id);
      const s = !vorher ? 'wartet' : eigen(z) ? 'erledigt' : 'machbar';
      st.set(id, s);
      return s === 'erledigt';
    };
    for (const id of ziele.keys()) fertig(id);
    // Wie viele Ziele warten (direkt oder über Umwege) auf jedes Ziel?
    const nach = new Map([...ziele.keys()].map((id) => [id, []]));
    for (const z of ziele.values()) for (const b of z.braucht) nach.get(b).push(z.id);
    const wirkung = new Map();
    for (const id of ziele.keys()) {
      const seen = new Set();
      const stack = [...nach.get(id)];
      while (stack.length) { const n = stack.pop(); if (!seen.has(n)) { seen.add(n); stack.push(...nach.get(n)); } }
      seen.delete(id);
      wirkung.set(id, seen.size);
    }
    return { st, nach, wirkung };
  }

  function gruppenFarben(ziele) {
    const namen = [...new Set([...ziele.values()].map((z) => z.gruppe).filter(Boolean))].sort();
    return new Map(namen.map((n, i) => [n, GRUPPEN[i % GRUPPEN.length]]));
  }

  // ---------- Dialog ----------
  async function oeffnen() {
    const tab = active;
    if (!tab?.project) return;
    aufraeumen(lauf); // ein alter, von einem anderen Dialog verdrängter Lauf
    try { mappen = new Map(((await bf.wissen.list())?.jobs || []).map((j) => [j.name, j])); } catch { mappen = new Map(); }
    if (active !== tab) return;
    const box = el('div', 'modal ziele');
    box.setAttribute('aria-labelledby', 'zieleTitel');
    const kopf = el('div', 'ziele-kopf');
    const h = el('h2', '', `Ziele: ${tab.project.split('/').pop()}`);
    h.id = 'zieleTitel';
    const summe = el('span', 'ziele-summe');
    const farbe = el('div', 'council-mode ziele-farbe');
    farbe.setAttribute('role', 'group');
    farbe.setAttribute('aria-label', 'Farbe nach');
    const nachZustand = el('button', 'on', 'Zustand');
    const nachGruppe = el('button', '', 'Gruppe');
    farbe.append(nachZustand, nachGruppe);
    // Namen an den Kugeln ein/aus (gemerkt).
    const namenAn = localStorage.getItem('bf.zieleNamen') !== '0';
    const namen = el('button', `ghost ziele-namen${namenAn ? ' on' : ''}`, 'Namen');
    namen.title = 'Namen der Ziele an den Kugeln zeigen oder ausblenden';
    namen.setAttribute('aria-pressed', String(namenAn));
    const zu = el('button', 'ghost ziele-zu', '✕');
    zu.title = 'Schließen (Esc)';
    zu.setAttribute('aria-label', 'Schließen');
    kopf.append(h, summe, el('span', 'spacer'), namen, farbe, zu);

    const buehne = el('div', 'ziele-buehne');
    const seite = el('aside', 'ziele-seite');
    const mitte = el('div', 'ziele-mitte');
    mitte.append(buehne, seite);
    const legende = el('div', 'ziele-legende');
    box.append(kopf, mitte, legende);

    lauf = { tab, box, buehne, seite, summe, legende, mtime: null, graph: null, timer: null, modus: 'zustand', daten: null, auswahl: null, namen: namenAn, schilder: null };
    const meinLauf = lauf;
    klicks(lauf);
    box.onDismiss = schliessen;
    zu.onclick = schliessen;
    nachZustand.onclick = () => { setModus('zustand'); nachZustand.classList.add('on'); nachGruppe.classList.remove('on'); };
    namen.onclick = () => {
      lauf.namen = !lauf.namen;
      localStorage.setItem('bf.zieleNamen', lauf.namen ? '1' : '0');
      namen.classList.toggle('on', lauf.namen);
      namen.setAttribute('aria-pressed', String(lauf.namen));
      schilderAn();
    };
    nachGruppe.onclick = () => { setModus('gruppe'); nachGruppe.classList.add('on'); nachZustand.classList.remove('on'); };
    showModal(box);
    zeigeHinweis('Lade …');

    const r = await bf.ziele.read(tab.key, null);
    if (lauf !== meinLauf) return;
    if (!r || r.none || r.retry) return leer(r?.retry);
    if (r.error) return zeigeHinweis('Die Datei ziele.json ist zu groß (über 2 MB).');
    try { await ladeLib(); } catch { return zeigeHinweis('Die 3D-Ansicht ließ sich nicht laden.'); }
    if (lauf !== meinLauf) return;
    aktualisiere(r);
    // Solange offen: alle 2 s nachsehen, ob Claude die Datei geändert hat.
    lauf.timer = setInterval(async () => {
      if (lauf !== meinLauf) return;
      if (!meinLauf.box.isConnected) return aufraeumen(meinLauf); // anderer Dialog hat ihn ersetzt
      const n = await bf.ziele.read(tab.key, lauf.mtime).catch(() => null);
      if (lauf === meinLauf && n && !n.same && !n.retry) {
        if (n.none) leer(false); else if (n.text != null) aktualisiere(n);
      }
    }, 2000);
  }

  // Graph abbauen (WebGL-Kontext sofort freigeben, sonst sammeln sich Kontexte an).
  function graphWeg(l) {
    schilderAus(l);
    if (!l?.graph) return;
    try { l.graph.pauseAnimation(); l.graph.renderer()?.forceContextLoss?.(); l.graph._destructor?.(); } catch { /* egal */ }
    l.graph = null;
    l.eingepasst = false;
    l.beobachter?.disconnect();
    l.beobachter = null;
  }
  function aufraeumen(l) {
    if (!l) return;
    clearInterval(l.timer);
    graphWeg(l);
    if (lauf === l) lauf = null;
  }
  function schliessen() {
    aufraeumen(lauf);
    closeModal();
  }

  function zeigeHinweis(text) {
    graphWeg(lauf); // sonst hängt ein späterer gültiger Stand den Graphen nicht wieder ein
    lauf.buehne.replaceChildren(el('p', 'ziele-hinweis', text));
  }

  function leer(retry) {
    graphWeg(lauf);
    lauf.mtime = null;
    lauf.daten = null;
    lauf.auswahl = null;
    lauf.summe.textContent = '';
    lauf.seite.replaceChildren();
    lauf.legende.replaceChildren();
    if (retry) return zeigeHinweis('Das Projekt dieses Tabs ist noch nicht ganz geladen. Bitte gleich noch einmal öffnen.');
    const p = el('div', 'ziele-leer');
    p.append(
      el('p', '', 'Für dieses Projekt gibt es noch keine Ziele.'),
      el('p', 'hint', 'Claude legt sie an: Ziele mit prüfbaren Bedingungen und was wovon abhängt. Danach siehst du hier, was erledigt ist, was jetzt machbar ist und was noch wartet.'),
    );
    const go = el('button', 'primary', 'Ziele mit Claude anlegen');
    go.onclick = () => { schliessen(); pasteToClaude('/bertfinity:ziele Ziele für dieses Projekt anlegen'); };
    p.append(go);
    lauf.buehne.replaceChildren(p);
  }

  function aktualisiere(r) {
    lauf.mtime = r.mtime;
    const d = lies(r.text);
    if (d.fehler) { lauf.daten = null; return zeigeHinweis(d.fehler); }
    if (!d.ziele.size) { leer(false); lauf.mtime = r.mtime; return; } // Stand merken, sonst zeichnet die Uhr alle 2 s neu
    const { st, nach, wirkung } = zustaende(d.ziele);
    lauf.daten = { ...d, st, nach, wirkung, farben: gruppenFarben(d.ziele) };
    zeichne();
    summe();
    legende();
    if (lauf.auswahl && d.ziele.has(lauf.auswahl)) zeigeZiel(lauf.auswahl); else naechster();
  }

  const farbeVon = (n) => {
    const { st, farben } = lauf.daten;
    if (lauf.modus === 'gruppe') return st.get(n.id) === 'erledigt' ? FARBE.erledigt : farben.get(n.gruppe) || '#8a8780';
    return FARBE[st.get(n.id)];
  };

  function zeichne() {
    const { ziele, st, wirkung } = lauf.daten;
    // Bestehende Knoten weiterverwenden, damit nichts herumspringt.
    const alt = new Map((lauf.graph?.graphData().nodes || []).map((n) => [n.id, n]));
    const nodes = [...ziele.values()].map((z) => Object.assign(alt.get(z.id) || {}, {
      id: z.id, titel: z.titel, gruppe: z.gruppe, wert: 1 + Math.min(6, wirkung.get(z.id)),
    }));
    const links = [];
    for (const z of ziele.values()) for (const b of z.braucht) links.push({ source: b, target: z.id });

    if (!lauf.graph) {
      lauf.buehne.replaceChildren();
      const g = window.ForceGraph3D({ controlType: 'orbit' })(lauf.buehne)
        .backgroundColor('#0d0e10')
        .showNavInfo(false)
        .nodeRelSize(4)
        .nodeVal(groesseVon)
        .nodeColor(farbeVon)
        .nodeOpacity(0.92)
        .nodeResolution(16)
        .nodeLabel((n) => {
          const d = el('div', 'ziele-tip');
          d.append(el('b', '', n.titel), el('br'), document.createTextNode(`${NAME[st0(n)]}${n.gruppe ? ` · ${n.gruppe}` : ''}`));
          return d;
        })
        .linkColor((l) => (st0(l.source) === 'erledigt' ? '#3a3d44' : '#6b6e76'))
        .linkOpacity(0.7)
        .linkWidth((l) => (st0(l.target) === 'machbar' ? 1.2 : 0.4))
        .linkDirectionalArrowLength(3.5)
        .linkDirectionalArrowRelPos(1)
        .linkDirectionalArrowColor(() => '#8a8780')
        // Fließende Punkte auf den Wegen, die gerade frei sind (Vorstufe erledigt, Ziel offen).
        .linkDirectionalParticles((l) => (st0(l.source) === 'erledigt' && st0(l.target) !== 'erledigt' ? 2 : 0))
        .linkDirectionalParticleWidth(1.6)
        .linkDirectionalParticleColor(() => FARBE.machbar)
        // Klicks wertet klicks() selbst aus. Kugeln nicht verschiebbar: Ziehen dreht immer.
        .enableNodeDrag(false)
        .cooldownTicks(200)
        // Nach dem ersten Einpendeln alles ins Bild holen (später nicht mehr, sonst springt die Kamera).
        .onEngineStop(() => { if (lauf?.graph === g && !lauf.eingepasst) { lauf.eingepasst = true; g.zoomToFit(700, 40); } });
      lauf.graph = g;
      // Größe an die Bühne binden (nicht nur ans Fenster): beim Öffnen steht das Layout noch nicht fest.
      lauf.beobachter = new ResizeObserver(() => groesse());
      lauf.beobachter.observe(lauf.buehne);
      groesse();
    }
    lauf.graph.graphData({ nodes, links });
    lauf.graph.nodeColor(farbeVon); // Farben neu auswerten
    schilderAn();
  }

  // ---------- Namen an den Kugeln ----------
  // Eine durchsichtige HTML-Schicht über dem Graphen; je Bild werden die Kugeln mit der Kamera
  // auf den Bildschirm umgerechnet. Text nur per textContent. Nur solange der Schalter an ist.
  const MAX_SCHILDER = 300;
  function schilderAus(l) {
    if (!l?.schilder) return;
    cancelAnimationFrame(l.schilder.raf);
    l.schilder.ebene.remove();
    l.schilder = null;
  }
  function schilderAn() {
    const l = lauf;
    if (!l?.graph || !l.daten) return;
    if (!l.namen) return schilderAus(l);
    if (!l.schilder) {
      const ebene = el('div', 'ziele-schilder');
      ebene.setAttribute('aria-hidden', 'true');
      l.buehne.append(ebene);
      l.schilder = { ebene, map: new Map(), raf: 0 };
      const schritt = () => {
        if (lauf !== l || !l.schilder) return;
        l.schilder.raf = requestAnimationFrame(schritt);
        try { setzeSchilder(l); } catch { /* nächstes Bild versucht es wieder */ }
      };
      l.schilder.raf = requestAnimationFrame(schritt);
    }
    // Schilder an die aktuellen Ziele anpassen.
    const { ebene, map } = l.schilder;
    const nodes = l.graph.graphData().nodes.slice(0, MAX_SCHILDER);
    const ids = new Set(nodes.map((n) => n.id));
    for (const [id, d] of map) if (!ids.has(id)) { d.remove(); map.delete(id); }
    for (const n of nodes) {
      let d = map.get(n.id);
      if (!d) { d = el('div', 'ziele-schild'); map.set(n.id, d); ebene.append(d); }
      if (d.textContent !== n.titel) d.textContent = n.titel;
      d.classList.toggle('erledigt', st0(n) === 'erledigt');
    }
  }
  // Rechnet eine Kugel auf die Bühne um: { x, y, rad, cz } in Pixeln, null = nicht im Bild.
  function projektor(l) {
    const cam = l.graph.camera();
    cam.updateMatrixWorld();
    const v = cam.matrixWorldInverse.elements;
    const p = cam.projectionMatrix.elements;
    const width = l.graph.width();
    const height = l.graph.height();
    return (n) => {
      if (!Number.isFinite(n.x) || !Number.isFinite(n.y) || !Number.isFinite(n.z)) return null;
      // Welt → Kamera
      const cx = v[0] * n.x + v[4] * n.y + v[8] * n.z + v[12];
      const cy = v[1] * n.x + v[5] * n.y + v[9] * n.z + v[13];
      const cz = v[2] * n.x + v[6] * n.y + v[10] * n.z + v[14];
      if (cz > -1) return null; // hinter der Kamera
      // Kamera → Bildschirm (Perspektive)
      const w = p[3] * cx + p[7] * cy + p[11] * cz + p[15];
      const sx = (p[0] * cx + p[4] * cy + p[8] * cz + p[12]) / w;
      const sy = (p[1] * cx + p[5] * cy + p[9] * cz + p[13]) / w;
      if (Math.abs(sx) > 1.2 || Math.abs(sy) > 1.2) return null;
      // Radius auf dem Bildschirm grob aus Größe und Entfernung.
      const rad = 4 * Math.cbrt(groesseVon(n) || 1) * p[5] * height / 2 / -cz;
      return { x: (sx + 1) / 2 * width, y: (1 - sy) / 2 * height, rad, cz };
    };
  }

  // ---------- Klicks ----------
  // Eigene Auswertung statt onNodeClick der Bibliothek: Die verwirft einen Klick, sobald die Maus auch
  // nur wenig wackelt, und kennt die Namen unter den Kugeln nicht.
  const WACKELN = 6;
  function treffer(l, e) {
    if (!l.graph || !l.daten) return null;
    const b = l.buehne.getBoundingClientRect();
    const x = e.clientX - b.left - l.buehne.clientLeft;
    const y = e.clientY - b.top - l.buehne.clientTop;
    const projekt = projektor(l);
    let kugel = null;
    let name = null;
    for (const n of l.graph.graphData().nodes) {
      const o = projekt(n);
      if (!o) continue;
      if (Math.hypot(o.x - x, o.y - y) <= Math.max(o.rad + 3, 9) && (!kugel || o.cz > kugel.cz)) kugel = { n, cz: o.cz };
      const d = l.schilder?.map.get(n.id);
      if (d && d.style.display !== 'none') {
        const q = d.getBoundingClientRect();
        if (e.clientX >= q.left - 2 && e.clientX <= q.right + 2 && e.clientY >= q.top - 2 && e.clientY <= q.bottom + 2 && (!name || o.cz > name.cz)) name = { n, cz: o.cz };
      }
    }
    return (kugel || name)?.n || null;
  }
  function klicks(l) {
    let ab = null;
    l.buehne.addEventListener('pointerdown', (e) => { ab = e.button === 0 && e.isPrimary ? { x: e.clientX, y: e.clientY, weit: false } : null; }, true);
    l.buehne.addEventListener('pointermove', (e) => {
      if (ab && Math.hypot(e.clientX - ab.x, e.clientY - ab.y) > WACKELN) ab.weit = true;
      if (!e.buttons) l.buehne.classList.toggle('treffer', !!treffer(l, e));
    }, true);
    l.buehne.addEventListener('pointercancel', () => { ab = null; }, true);
    l.buehne.addEventListener('pointerup', (e) => {
      const klick = ab && !ab.weit && Math.hypot(e.clientX - ab.x, e.clientY - ab.y) <= WACKELN;
      ab = null;
      if (!klick || lauf !== l || !l.graph || !l.daten) return;
      const n = treffer(l, e);
      if (n) { zeigeZiel(n.id); fokus(n); } else naechster();
    }, true);
  }

  function setzeSchilder(l) {
    const projekt = projektor(l);
    const wahl = l.auswahl;
    for (const n of l.graph.graphData().nodes) {
      const d = l.schilder.map.get(n.id);
      if (!d) continue;
      const o = projekt(n);
      if (!o) { d.style.display = 'none'; continue; }
      const { x, y, rad, cz } = o;
      const tr = `translate(${x.toFixed(1)}px, ${(y + rad + 3).toFixed(1)}px) translateX(-50%)`;
      if (d.style.display) d.style.display = '';
      if (d.style.transform !== tr) d.style.transform = tr;
      d.style.zIndex = String(Math.max(1, Math.round(10000 + cz))); // nähere vorne (nur innerhalb der Ebene)
      d.classList.toggle('gewaehlt', n.id === wahl);
    }
  }
  const groesseVon = (n) => (st0(n) === 'machbar' ? n.wert * 1.6 : st0(n) === 'erledigt' ? n.wert * 0.7 : n.wert);
  const st0 = (n) => lauf?.daten?.st.get(typeof n === 'object' ? n.id : n) || 'wartet';

  function groesse() {
    if (!lauf?.graph) return;
    const w = Math.max(200, Math.floor(lauf.buehne.clientWidth));
    const h = Math.max(200, Math.floor(lauf.buehne.clientHeight));
    if (lauf.graph.width() !== w || lauf.graph.height() !== h) lauf.graph.width(w).height(h);
  }

  function fokus(n) {
    if (n.x == null) return;
    const dist = 220;
    const f = 1 + dist / Math.max(1, Math.hypot(n.x, n.y, n.z));
    lauf.graph.cameraPosition({ x: n.x * f, y: n.y * f, z: n.z * f }, n, 900);
  }

  function setModus(m) {
    if (!lauf) return;
    lauf.modus = m;
    if (lauf.graph) lauf.graph.nodeColor(farbeVon);
    legende();
  }

  function summe() {
    const z = { erledigt: 0, machbar: 0, wartet: 0 };
    for (const s of lauf.daten.st.values()) z[s]++;
    lauf.summe.textContent = `${z.erledigt} erledigt · ${z.machbar} jetzt machbar · ${z.wartet} warten`;
  }

  function punkt(farbe, text) {
    const s = el('span', 'ziele-punkt');
    const i = el('i');
    i.style.background = farbe;
    s.append(i, document.createTextNode(text));
    return s;
  }

  function legende() {
    if (!lauf?.daten) return;
    const l = lauf.legende;
    l.replaceChildren();
    if (lauf.modus === 'gruppe') {
      for (const [n, f] of lauf.daten.farben) l.append(punkt(f, n));
      l.append(punkt(FARBE.erledigt, 'erledigt'));
    } else {
      for (const k of ['machbar', 'wartet', 'erledigt']) l.append(punkt(FARBE[k], NAME[k]));
    }
    l.append(el('span', 'ziele-tipp', 'Ziehen dreht · Scrollen zoomt · Klick zeigt ein Ziel · Pfeil: „wird gebraucht von“'));
    if (lauf.daten.zuViele) l.append(el('span', 'ziele-tipp', `Nur die ersten ${MAX_ZIELE} Ziele.`));
  }

  // Ohne Auswahl: das beste nächste Ziel (jetzt machbar, auf das die meisten warten).
  function naechster() {
    if (!lauf?.daten) return;
    lauf.auswahl = null;
    const { ziele, st, wirkung } = lauf.daten;
    const machbar = [...ziele.values()].filter((z) => st.get(z.id) === 'machbar')
      .sort((a, b) => wirkung.get(b.id) - wirkung.get(a.id) || a.titel.localeCompare(b.titel, 'de'));
    const s = lauf.seite;
    s.replaceChildren(el('div', 'manage-section', 'Als Nächstes'));
    if (!machbar.length) {
      const alle = [...st.values()].every((x) => x === 'erledigt');
      s.append(el('p', 'hint', alle ? 'Alle Ziele sind erledigt. 🎉' : 'Gerade ist nichts frei: Alles Offene wartet auf etwas anderes. Vielleicht hängt etwas im Kreis?'));
      return;
    }
    for (const z of machbar.slice(0, 5)) {
      const b = el('button', 'ziele-item');
      const w = wirkung.get(z.id);
      b.append(el('span', 'ziele-item-t', z.titel), el('span', 'ziele-item-s', w ? `${w} ${w === 1 ? 'Ziel wartet' : 'Ziele warten'} darauf` : 'nichts wartet darauf'));
      b.onclick = () => { zeigeZiel(z.id); const n = lauf.graph?.graphData().nodes.find((x) => x.id === z.id); if (n) fokus(n); };
      s.append(b);
    }
    if (machbar.length > 5) s.append(el('p', 'hint', `… und ${machbar.length - 5} weitere`));
  }

  function zeigeZiel(id) {
    const { ziele, st, nach } = lauf.daten;
    const z = ziele.get(id);
    if (!z) return naechster();
    lauf.auswahl = id;
    const s = lauf.seite;
    const zust = st.get(id);
    const zur = el('button', 'ghost ziele-zurueck', '← Als Nächstes');
    zur.onclick = () => naechster();
    const badge = el('span', `ziele-badge z-${zust}`, NAME[zust]);
    s.replaceChildren(zur, el('h3', 'ziele-titel', z.titel), badge);
    if (z.gruppe) s.append(el('p', 'hint', `Gruppe: ${z.gruppe}`));
    if (z.notiz) s.append(el('p', 'ziele-notiz', z.notiz));
    s.append(el('div', 'manage-section', 'Fertig, wenn'));
    const ul = el('ul', 'ziele-bed');
    if (!z.bedingungen.length) ul.append(el('li', 'hint', 'Noch keine Bedingung. Ohne Bedingung gilt das Ziel nie als erledigt.'));
    for (const b of z.bedingungen) {
      const li = el('li', b.erledigt ? 'ok' : '');
      li.append(el('span', 'ziele-check', b.erledigt ? '✓' : ''), document.createTextNode(b.text));
      ul.append(li);
    }
    s.append(ul);
    const liste = (titel, ids) => {
      if (!ids.length) return;
      s.append(el('div', 'manage-section', titel));
      for (const i of ids) {
        const o = ziele.get(i);
        const b = el('button', 'ziele-item');
        b.append(el('span', 'ziele-item-t', o.titel), el('span', `ziele-item-s z-${st.get(i)}`, NAME[st.get(i)]));
        b.onclick = () => { zeigeZiel(i); const n = lauf.graph?.graphData().nodes.find((x) => x.id === i); if (n) fokus(n); };
        s.append(b);
      }
    };
    liste('Braucht vorher', z.braucht);
    liste('Darauf warten', nach.get(id) || []);
    if (z.auftrag) {
      // Name oben schon geprüft (nur a-z, 0-9, -); main liest nur aus auftraege/. Mappen liegen nur auf
      // diesem Mac, ziele.json kann aus einem geteilten oder fremden Projekt kommen: Knopf nur, wenn es die
      // Mappe hier gibt und sie zu diesem Projekt gehört (gleiche Regel wie im Agentur-Wissen).
      const j = mappen.get(z.auftrag);
      if (j && mappeGehoert(lauf.tab?.project, j)) {
        const m = el('button', 'ziele-mappe', `Auftragsmappe öffnen: ${z.auftrag}`);
        m.type = 'button';
        m.onclick = async () => {
          const l = lauf;
          let r = null;
          try { r = await bf.wissen.read('auftrag', j.name); } catch { /* weg */ }
          if (!r?.text) { m.disabled = true; m.textContent = 'Diese Mappe gibt es nicht mehr.'; return; }
          if (!l || lauf !== l) return; // Graph inzwischen zu
          aufraeumen(l); // erst jetzt abbauen: die Mappe ist sicher da
          openJob(j, { vomStreifen: true });
        };
        s.append(m);
      } else {
        s.append(el('p', 'hint', j ? `Auftragsmappe ${z.auftrag} gehört zu einem anderen Projekt.` : `Auftragsmappe ${z.auftrag} (noch) nicht gefunden. Neu angelegt? Dann Ziele schließen und wieder öffnen.`));
      }
    }
    if (zust !== 'erledigt') {
      const go = el('button', 'primary ziele-go', 'Mit Claude weitermachen');
      go.title = 'Claude bekommt dieses Ziel und schlägt den nächsten Schritt vor';
      go.onclick = () => {
        schliessen();
        // Nur die geprüfte id, nie Text aus der Datei: den liest Claude selbst, als Material.
        pasteToClaude(`Ziel mit der id ${z.id} in .bertfinity/ziele.json: Was ist der nächste Schritt? Schau dir die offenen Bedingungen an und schlag vor, wie wir sie erfüllen.`);
      };
      s.append(go);
    }
    const weg = el('button', 'ghost ziele-weg', 'Ziel entfernen …');
    weg.title = 'Nimmt das Ziel aus dem Graphen. Dateien und Auftragsmappen bleiben.';
    weg.onclick = () => entferne(id, weg);
    s.append(weg);
  }

  // Entfernen fragt main in einem eigenen Fenster nach und schreibt ziele.json (dateien.js).
  async function entferne(id, knopf) {
    const l = lauf;
    knopf.disabled = true;
    let r = null;
    try { r = await bf.ziele.remove(l.tab.key, id, l.mtime); } catch { /* unten */ }
    if (lauf !== l) return;
    knopf.disabled = false;
    if (r?.cancelled) return;
    await neuLesen(l);
    if (lauf !== l || !l.daten && !r?.ok) return;
    if (!r?.ok) return meldung(r?.changed ? 'Claude hat die Ziele gerade geändert. Bitte sieh nach und versuch es noch einmal.' : 'Das Ziel ließ sich nicht entfernen. Ist der Projektordner beschreibbar?');
    if (l.daten) naechster();
    const p = meldung('Ziel entfernt.');
    const u = el('button', 'ghost', 'Rückgängig');
    u.onclick = async () => {
      u.disabled = true;
      const z = await bf.ziele.undo(l.tab.key).catch(() => null);
      if (lauf !== l) return;
      await neuLesen(l);
      if (lauf !== l) return;
      if (z?.ok) { if (l.daten?.ziele.has(id)) zeigeZiel(id); } else meldung('Rückgängig ging nicht, die Ziele wurden inzwischen geändert. Der Stand davor liegt in .bertfinity/ziele-vorher.json.');
    };
    p.append(u);
  }
  async function neuLesen(l) {
    const n = await bf.ziele.read(l.tab.key, null).catch(() => null);
    if (lauf !== l || !n) return;
    if (n.none) leer(false); else if (n.text != null) aktualisiere(n);
  }
  function meldung(text) {
    lauf.seite.querySelector('.ziele-meldung')?.remove();
    const p = el('div', 'ziele-meldung');
    p.setAttribute('role', 'status');
    p.append(el('span', '', text));
    lauf.seite.prepend(p);
    return p;
  }

  window.openZiele = oeffnen;
  const knopf = document.getElementById('projectZiele');
  if (knopf) knopf.onclick = oeffnen;
})();
