// Bertfinity – Hilfe: Hilfe-Zentrale (Themen, Suche, kleine Szenen) und „Zeig's mir“-Rundgang.
// Idee: Eine verkleinerte Karte der App („Mini-Bertfinity“). Die Startseite ist eine klickbare
// Landkarte; öffnet man ein Thema, fährt die Karte zur passenden Stelle und die Pixel-Figuren
// (avatars.js) spielen dort vor, wie es geht. Kamera und Bewegungen laufen fließend, Auftauchen in
// kleinen Pixel-Stufen (hilfe.css).
// „Zeig's mir“ hebt danach das echte Element in der App hervor (Spot-Rundgang).
// Nutzt aus avatars.js: avatarFor; aus renderer.js (falls vorhanden): closePopover, focusTerminal; aus preload: bf.onMenu.
// Bietet: window.hilfe = { open(themaId?), close(), tour(), show(themaId) }.
(() => {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  // Pixel-Figur aus avatars.js; Zustand über .px-work / .px-wait (Regeln in styles.css, „Figuren“).
  // Bewusst ohne die Klasse .agent, damit renderer.js (refreshLights) die Hilfe-Figuren nicht anfasst.
  const TINT = { claude: '#ffb347', design: '#c792ea', code: '#6aa6ff', seo: '#3ddc84', redaktion: '#ff7eb6', research: '#5fd7d7', qa: '#ff6b6b', video: '#7b7fe8' };
  function pix(id, st, color) {
    const e = document.createElement('span');
    e.className = 'h-pix' + (st === 'work' ? ' px-work' : st === 'wait' ? ' px-wait' : '');
    const custom = !TINT[id];
    e.innerHTML = window.avatarFor ? window.avatarFor(id, custom ? { custom: true, color } : undefined) : '';
    e.querySelector('img')?.remove();
    e.style.setProperty('--av-tint', TINT[id] || `var(--c-${color || 'green'})`);
    if (custom) e.style.setProperty('--agent-color', `var(--c-${color || 'green'})`);
    e.style.setProperty('--av-delay', `${-(Math.random() * 4).toFixed(2)}s`);
    return e;
  }

  // ---------- Karte: Bereiche der App in Mini-Koordinaten (480 × 270) ----------
  const R = {
    agents: { x: 82, y: 1, w: 200, h: 32 },
    manage: { x: 284, y: 3, w: 25, h: 13 },
    wissen: { x: 284, y: 17, w: 25, h: 13 },
    order: { x: 319, y: 8, w: 46, h: 18 },
    council: { x: 365, y: 8, w: 94, h: 18 },
    help: { x: 461, y: 9, w: 17, h: 16 },
    drop: { x: 4, y: 38, w: 80, h: 38 },
    recent: { x: 4, y: 76, w: 80, h: 13 },
    kunde: { x: 4, y: 89, w: 80, h: 13 },
    tree: { x: 4, y: 102, w: 80, h: 62 },
    memory: { x: 4, y: 204, w: 80, h: 66 },
    tabs: { x: 88, y: 34, w: 206, h: 16 },
    toggles: { x: 296, y: 35, w: 82, h: 14 },
    term: { x: 90, y: 52, w: 288, h: 186 },
    composer: { x: 118, y: 240, w: 234, h: 22 },
    usage: { x: 382, y: 37, w: 96, h: 14 },
    skills: { x: 382, y: 52, w: 96, h: 216 },
  };
  const CHIPS = [['claude', 'Claude', 86], ['design', 'Design', 114], ['code', 'Code', 138], ['seo', 'SEO/GEO', 162],
    ['redaktion', 'Redaktion', 186], ['research', 'Research', 210], ['qa', 'QA', 234], ['video', 'Video', 258]];
  const chipX = (id) => CHIPS.find((c) => c[0] === id)[2];

  // ---------- kleine Bausteine ----------
  function h(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function at(e, x, y, w, hh) {
    Object.assign(e.style, { left: `${x}px`, top: `${y}px` });
    if (w != null) e.style.width = `${w}px`;
    if (hh != null) e.style.height = `${hh}px`;
    return e;
  }
  // Darsteller einer Szene. a = Bewegungsart (siehe hilfe.css: h-in1 … h-pop), f = Startversatz für Bewegungen.
  const box = (x, y, w, hh, cls, a, text, f) => ({ k: 'box', x, y, w, h: hh, cls, a, text, f });
  const fig = (id, st, x, y, s, a, f) => ({ k: 'fig', id, st, x, y, s, a, f });
  const cur = (x, y, a, f) => ({ k: 'cur', x, y, a: a || 'click', f: f || [36, 30] });
  const ring = (r, a, pad = 2) => box(r.x - pad, r.y - pad, r.w + pad * 2, r.h + pad * 2, 'ring', a || 'glow');
  const line = (x, y, w, a, cls = '') => box(x, y, w, 3, 'ln ' + cls, a);
  // Schild in der Agenten-Leiste in einem anderen Zustand (deckt das ruhige Schild ab).
  const chip = (id, st, a, extra = '') => box(chipX(id), 4, 22, 26, `chip ${st} ${extra}`, a, null, null, id);

  // ---------- Themen ----------
  const GROUPS = [
    ['start', 'Loslegen'],
    ['claude', 'Mit Claude arbeiten'],
    ['team', 'Dein Team und die Agentur'],
    ['auto', 'Läuft von allein'],
    ['mehr', 'Verbindungen und Tipps'],
  ];

  const T = [
    {
      id: 'projekt', g: 'start', t: 'Projekt öffnen und Tabs', map: ['drop', 'recent', 'tabs'],
      s: 'Ein Projekt ist ein Ordner auf deinem Mac. Claude arbeitet immer in genau einem Ordner.',
      steps: [
        'Zieh einen Ordner links auf „Projekt hierher ziehen“ oder klick darauf und wähl ihn aus.',
        'Claude startet sofort in diesem Ordner. Darunter siehst du seine Dateien.',
        'Für ein weiteres Projekt öffnest du mit + oder ⌘T einen neuen Tab. ⌘1 bis ⌘9 springen zu einem Tab, ⌘W schließt ihn.',
        'Du kannst auch den letzten Tab schließen. Dann steht in der Mitte „Kein Tab offen“, und ein Klick auf „Neuer Tab“ (oder ⌘T) öffnet wieder einen. Klickst du ohne Tab auf „Auftrag geben“ oder „Stand merken“, öffnet sich von selbst ein neuer Tab.',
        'Unter „Zuletzt“ findest du die Projekte, die du zuletzt geöffnet hast. Ein Klick öffnet eins davon.',
        'Beendest du Bertfinity, kommen beim nächsten Start alle Tabs zurück, und Claude setzt die Gespräche fort, wo du aufgehört hast.',
        'Frühere Gespräche holst du über die kleine Sprechblase mit dem Kreispfeil im Tab zurück. Ein Klick zeigt die letzten Gespräche dieses Projekts, ein Klick auf eins setzt es fort.',
      ],
      k: 'ordner öffnen ziehen drop tab tabs neuer projekt starten zuletzt letzte projekte verlauf gespräch gespräche frühere alte wiederherstellen fortsetzen resume sprechblase neustart schließen schliessen letzter alle kein tab offen',
      show: [
        { sel: '#dropzone', title: 'Projekt hierher ziehen', text: 'Ordner hierher ziehen oder klicken und auswählen.' },
        { sel: '#recentPick', title: 'Zuletzt', text: 'Die zuletzt geöffneten Projekte. Eins wählen, und Claude startet dort. Erscheint, sobald du ein Projekt geöffnet hast.' },
        { sel: '#tabs', title: 'Tabs', text: 'Jeder Tab ist ein eigenes Terminal mit eigenem Projekt. Das Lämpchen leuchtet grün, solange Claude dort arbeitet, bernsteinfarben, wenn Claude auf dich wartet, und rot nach einem Fehler.' },
        { sel: '.tab.on .tab-hist:not([hidden])', title: 'Frühere Gespräche', text: 'Zeigt die letzten Gespräche dieses Projekts. Ein Klick auf eins setzt es fort.', missing: 'Die Sprechblase erscheint im Tab, sobald es in diesem Projekt frühere Gespräche gibt.' },
        { sel: '#noTabs:not([hidden])', title: 'Kein Tab offen', text: 'Alle Tabs sind zu. „Neuer Tab“ oder ⌘T öffnet wieder einen.', missing: 'Diese Fläche erscheint, wenn du alle Tabs geschlossen hast.' },
      ],
      focus: { x: 0, y: 30, w: 210, h: 118 },
      scene: () => [
        ring(R.drop, 'glow'),
        box(30, 48, 26, 18, 'folder', 'move', null, [120, 70]),
        fig('claude', 'work', 48, 36, 20, 'move', [120, 70]),
        box(8, 104, 60, 5, 'txt b', 'in3', 'Sommerkampagne'),
        line(12, 114, 44, 'grow2'), line(12, 122, 56, 'grow2'), line(12, 130, 38, 'grow2'),
        box(92, 37, 48, 11, 'tabname', 'in3', 'Sommerkampagne'),
      ],
    },
    {
      id: 'claude', g: 'start', t: 'Claude starten', map: ['term'],
      s: 'Claude läuft in einem Terminal. Meist musst du dafür gar nichts tun.',
      steps: [
        'Öffnest du ein Projekt, startet Claude von selbst in diesem Ordner.',
        'In einem leeren Tab tippst du claude und drückst Enter.',
        '„Rat fragen“, „Auftrag geben“ und „Stand merken“ starten Claude ebenfalls, falls es noch nicht läuft. Startet Claude nicht (zum Beispiel weil im Terminal eine Frage wartet oder die Anmeldung fehlt), fügt Bertfinity nichts ein und sagt es dir über dem Terminal.',
        'Mit /exit beendest du Claude. Der Tab bleibt offen.',
      ],
      k: 'starten claude terminal exit beenden befehl',
      show: [{ sel: '#terminal', title: 'Hier läuft Claude', text: 'Im Terminal arbeitet Claude. Mit den Schaltern oben rechts legst du Eingabefeld und Ausgabefeld darüber.' }],
      focus: { x: 90, y: 40, w: 220, h: 110 },
      scene: () => [
        box(96, 56, 70, 6, 'txt mono', 'grow', '~ robert$ claude'),
        fig('claude', 'idle', 168, 66, 40, 'pop'),
        box(150, 112, 80, 12, 'bubble left', 'in4', 'Hallo! Woran arbeiten wir?'),
      ],
    },
    {
      id: 'eingabe', g: 'start', t: 'Eingabefeld und Ausgabefeld', map: ['composer', 'toggles'],
      s: 'Du schreibst unten in ein Feld. Claudes Antworten liest du darüber wie in einem Chat.',
      steps: [
        'Schreib ins Eingabefeld und schick mit Enter ab. Mit + hängst du Dateien an.',
        'Einen blassen Vorschlag im Feld übernimmst du mit Pfeil rechts oder Tab.',
        'Schickst du etwas, während Claude noch arbeitet, steht es blass mit „Wartet“ da, bis Claude es liest.',
        'Fragt Claude etwas oder braucht eine Freigabe, kommt das Terminal von selbst nach vorn. Mit den Schaltern „Eingabefeld“ und „Ausgabefeld“ wechselst du jederzeit zum reinen Terminal.',
      ],
      k: 'schreiben senden chat antwort ausgabe eingabe schalter terminal vorschlag wartet anhängen',
      show: [
        { sel: '#composerToggle, #chatToggle', title: 'Die zwei Schalter', text: 'Eingeschaltet (bernsteinfarben) siehst du Eingabefeld und Ausgabefeld. Ausgeschaltet siehst du das reine Terminal.' },
        { sel: '#composer', title: 'Eingabefeld', text: 'Hier schreibst du Claude. Enter schickt ab.', missing: 'Das Eingabefeld erscheint, sobald Claude im Tab läuft. Öffne dazu zuerst ein Projekt.' },
      ],
      focus: { x: 90, y: 34, w: 290, h: 236 },
      scene: () => [
        box(126, 247, 80, 8, 'txt', 'grow', 'Mach mir drei Logo-Ideen'),
        box(252, 66, 100, 13, 'bubble', 'in2', 'Mach mir drei Logo-Ideen'),
        fig('claude', 'work', 104, 86, 16, 'in2'),
        line(124, 92, 170, 'grow2'), line(124, 101, 150, 'grow2'), line(124, 110, 120, 'in3'),
        box(124, 122, 90, 12, 'card', 'in4', '1 · Wortmarke in Bernstein'),
        ring(R.toggles, 'in4'),
      ],
    },
    {
      id: 'dateien', g: 'start', t: 'Dateien ansehen und an Claude geben', map: ['tree'],
      s: 'Links siehst du, was im Projekt liegt und was Claude gerade gemacht hat, ohne in den Finder zu wechseln.',
      steps: [
        'Bilder, PDFs und Gestaltungsdateien zeigen in der Liste ein kleines Vorschaubild, andere Dateien ein Symbol.',
        'Ein Klick markiert eine Datei. Die Leertaste zeigt sie groß in der Vorschau (Quick Look, bei Bildern, PDFs, Gestaltungsdateien, Texten und Videos), noch einmal Leertaste schließt sie. Ein Doppelklick öffnet sie im passenden Programm, Enter geht auch. Mit den Pfeiltasten gehst du durch die Liste.',
        'Die Liste hält sich selbst aktuell. Neue Dateien bekommen einen vollen Punkt, geänderte einen Ring, ein zugeklappter Ordner einen kleinen Punkt, wenn darin etwas Neues liegt. Der Punkt verschwindet, sobald du die Datei markierst oder ansiehst.',
        'An Claude geben: Klick auf die kleine Sprechblase rechts in der Zeile (oder ⌘Enter). Die Datei landet als @Verweis im Eingabefeld.',
        'Nennt Claude im Ausgabefeld ein Bild aus dem Projekt, erscheint darunter ein kleines Bild. Ein Klick darauf zeigt es groß.',
        'Rechtsklick auf eine Datei zeigt sie in Spozfinder. Du kannst auch Dateien aus dem Finder ins Eingabefeld ziehen oder sie mit + anhängen.',
      ],
      k: 'datei dateien pfad anhängen ziehen baum liste @ verweis bild bilder pdf vorschau vorschaubild quick look leertaste doppelklick öffnen neu geändert punkt ergebnis ergebnisse sehen',
      show: [
        { sel: '#tree', title: 'Deine Dateien', text: 'Bilder und PDFs mit Vorschaubild. Klick markiert, Leertaste zeigt groß, Doppelklick öffnet. Neues hat einen Punkt.', missing: 'Die Dateiliste siehst du, sobald ein Projekt offen ist.' },
        { sel: '#tree li.file', title: 'An Claude geben', text: 'Fährst du über eine Zeile oder markierst sie, erscheint rechts die kleine Sprechblase. Ein Klick darauf (oder ⌘Enter) gibt die Datei an Claude.', missing: 'Sobald das Projekt Dateien hat, steht hier die erste.' },
      ],
      focus: { x: 0, y: 84, w: 372, h: 186 },
      scene: () => [
        box(6, 112, 76, 8, 'hl', 'in1', 'logo.png'),
        box(8, 113, 6, 6, 'thumb', 'in1'),
        box(12.5, 111.8, 2.6, 2.6, 'dot', 'in2'),
        box(150, 70, 96, 70, 'win', 'in3'),
        box(162, 82, 72, 50, 'thumb big', 'in3'),
        cur(74, 116, 'click', [36, 30]),
        box(126, 246, 46, 10, 'pill', 'move2', '@logo.png', [-110, -130]),
      ],
    },
    {
      id: 'skills', g: 'claude', t: 'Skills', map: ['skills'],
      s: 'Skills sind Fachwissen und feste Abläufe, die Claude für bestimmte Aufgaben mitbringt.',
      steps: [
        'Rechts stehen alle Skills, die Claude in diesem Projekt kennt.',
        'Klick auf einen Skill: Er steht dann als /befehl im Eingabefeld. Schreib dazu, was du willst, und schick ab.',
        'Mit „Filtern …“ findest du schnell den richtigen.',
      ],
      k: 'skill skills befehl slash filtern fachwissen logo-design',
      show: [{ sel: '.sidebar.right', title: 'Skills', text: 'Klick auf einen Skill, und er steht im Eingabefeld.' }],
      focus: { x: 280, y: 34, w: 200, h: 236 },
      scene: () => [
        box(384, 90, 92, 12, 'hl', 'in1', '/logo-design'),
        cur(430, 96),
        box(300, 246, 52, 10, 'pill', 'move2', '/logo-design', [84, -150]),
      ],
    },
    {
      id: 'memory', g: 'claude', t: 'Stand merken', map: ['memory'],
      s: 'Claude schreibt den Stand auf, damit du später nahtlos weitermachen kannst.',
      steps: [
        'Klick unten links auf „Stand merken“.',
        'Claude hält fest, was erledigt ist, was du entschieden hast und was als Nächstes kommt.',
        'Den Projektstand legt Claude auch im Projektordner ab (versteckter Ordner .bertfinity). Liegt der Ordner in der Cloud, können Kollegen und dein zweiter Mac damit weitermachen. Persönliches bleibt privat.',
        'Später, auch in einer neuen Sitzung, sagst du einfach „weiter“.',
        'Der Projektordner bekommt dabei im Finder das orange Etikett.',
        'Wird ein Gespräch sehr lang, arbeitet Claude ungenauer (man nennt das „Context Rot“). Bertfinity zeigt dann über dem Terminal einen Hinweis. „Speichern und neu anfangen“ lässt Claude den Stand festhalten und beginnt ein frisches Gespräch, das den Stand gleich mitbekommt. Das alte Gespräch bleibt unter „Frühere Gespräche“. „Später“ fragt erst wieder, wenn das Gespräch noch deutlich länger geworden ist.',
      ],
      k: 'stand merken memory gedächtnis speichern weiter projektstand cloud kollegen bertfinity etikett orange finder lang langes gespräch context rot kontext neu anfangen frisch clear ungenau',
      show: [
        { sel: '#memoryBtn', title: 'Stand merken', text: 'Ein Klick, und Claude schreibt den Stand für „weiter“ auf.' },
        { sel: '#ctxHint:not([hidden])', title: 'Langes Gespräch', text: 'Stand speichern und frisch weitermachen, damit Claude genau bleibt.', missing: 'Dieser Hinweis erscheint über dem Terminal, wenn ein Gespräch sehr lang geworden ist.' },
      ],
      focus: { x: 0, y: 140, w: 220, h: 130 },
      scene: () => [
        cur(40, 214),
        box(118, 168, 70, 48, 'card note', 'move2', 'Stand\nfertig: Logo\noffen: Farben\nweiter: Flyer', [-80, 50]),
        box(118, 150, 22, 15, 'folder', 'in1'),
        box(135, 147, 7, 7, 'tag', 'pop'),
      ],
    },
    {
      id: 'browser', g: 'claude', t: 'Browser, Claude Desktop und iPhone', map: ['memory'],
      s: 'Drei Knöpfe unten links verbinden Claude mit Chrome, mit der Claude-App am Mac und mit deinem iPhone.',
      steps: [
        '„Browser öffnen“: Claude öffnet ein Chrome-Fenster, das es selbst bedienen kann. Dafür braucht Chrome die Erweiterung „Claude in Chrome“.',
        '„Claude Desktop“: speichert den Stand, beendet Claude im Tab und öffnet das Gespräch in der Claude-App. Braucht Claude Desktop und ein Claude-Abo.',
        '„Am iPhone“: führt das Gespräch in der Claude-App weiter. Dort auf „Code“ tippen und das Gespräch wählen. Alles läuft weiter an deinem Mac: Der Tab muss offen und der Mac wach bleiben. Solange verbunden ist, liegt der Gesprächsverlauf auch bei Anthropic, und wer in dein Claude-Konto kommt, kann mitschreiben. Noch ein Klick auf den Knopf zeigt den QR-Code und „Trennen“. Braucht ein Claude-Abo und am iPhone dasselbe Konto.',
      ],
      k: 'browser chrome internet webseite desktop claude app übergeben iphone ipad handy telefon unterwegs mobil qr fernsteuerung remote control',
      show: [
        { sel: '#browserBtn', title: 'Browser öffnen', text: 'Claude öffnet ein Chrome-Fenster, das es steuern kann.' },
        { sel: '#desktopBtn', title: 'Claude Desktop', text: 'Gibt das Gespräch an die Claude-App weiter.' },
        { sel: '#phoneBtn', title: 'Am iPhone', text: 'Führt das Gespräch in der Claude-App am iPhone weiter.' },
      ],
      focus: { x: 0, y: 150, w: 240, h: 120 },
      scene: () => [
        cur(40, 229),
        ring({ x: 6, y: 225, w: 76, h: 9 }, 'glow'),
        box(112, 168, 110, 72, 'win', 'pop'),
        fig('claude', 'work', 150, 192, 34, 'pop'),
      ],
    },
    {
      id: 'codex', g: 'claude', t: 'Mit Codex weiter', map: ['memory'],
      s: 'Claudes Limit ist erreicht? Codex von OpenAI macht an derselben Stelle weiter.',
      steps: [
        'Einmal einrichten: Codex installieren (im Terminal „brew install --cask codex“). Beim ersten Start meldest du dich mit deinem ChatGPT-Konto an.',
        '„Mit Codex weiter“ unten links, oder der Knopf im roten Hinweis, wenn Claudes Limit erreicht ist: Ein neuer Tab öffnet sich, und Codex kennt den letzten Teil des Gesprächs, den Projektstand, das Agentur-Handbuch und den Kunden.',
        'Codex schlüpft je nach Aufgabe in die Rollen deiner Agenten (Design, Redaktion, QA …) und liest deren Anweisung und Notizen. Es ist aber ein Codex, der die Rollen wechselt: Die Figuren oben leuchten nur bei Claude.',
        'Schreiben kannst du auch bei Codex im Eingabefeld. Codex’ Antworten stehen im Terminal, ebenso seine Rückfragen: Klick dafür ins Terminal.',
        '„Zurück zu Claude“ (derselbe Knopf im Codex-Tab): Claude bekommt einen Bericht, was mit Codex passiert ist.',
        'Wichtig: Was Codex bekommt und liest, geht an OpenAI. Überleg das bei Kundenprojekten vorher.',
      ],
      k: 'codex openai chatgpt gpt limit erreicht umstellen wechseln andere ki weiterarbeiten zurück',
      show: [{ sel: '#codexBtn', title: 'Mit Codex weiter', text: 'Öffnet Codex in einem neuen Tab. Dort heißt der Knopf „Zurück zu Claude“.' }],
      focus: { x: 0, y: 150, w: 240, h: 120 },
      scene: () => [
        cur(40, 250),
        ring({ x: 6, y: 258, w: 76, h: 9 }, 'glow'),
        box(112, 168, 110, 72, 'win', 'pop'),
        box(122, 182, 80, 40, 'card note', 'in4', 'Codex\nmacht weiter'),
      ],
    },
    {
      id: 'limit', g: 'claude', t: 'Nutzungslimit', map: ['usage'],
      s: 'Zwei kleine Balken zeigen, wie viel von deinem Claude-Kontingent schon verbraucht ist.',
      steps: [
        'Rechts über den Skills: „Sitzung“ für die aktuellen 5 Stunden, „Woche“ für die ganze Woche.',
        'Fährst du mit der Maus darüber, steht statt des Balkens, ab wann es wieder frei ist: bei der Sitzung die Uhrzeit, bei der Woche Tag, Datum und Uhrzeit.',
        'Die Balken erscheinen, sobald Claude im Tab einmal geantwortet hat. Nur mit Claude-Abo.',
        'Hast du „Mit Codex weiter“ benutzt, stehen darunter die Balken von Codex.',
      ],
      k: 'limit nutzung kontingent verbrauch balken sitzung woche abo',
      show: [{ sel: '#usage', title: 'Nutzungslimit', text: 'Oben Sitzung, unten Woche. Rot wird es ab 90 Prozent.', missing: 'Die Balken erscheinen rechts über den Skills, sobald Claude einmal geantwortet hat (nur mit Claude-Abo).' }],
      focus: { x: 360, y: 30, w: 120, h: 64 },
      scene: () => [
        box(410, 39.5, 42, 2.5, 'bar', 'grow'),
        box(410, 45.5, 18, 2.5, 'bar', 'grow2'),
        box(392, 56, 84, 12, 'tip', 'in4', 'Wird um 18:30 zurückgesetzt'),
      ],
    },
    {
      id: 'agenten', g: 'team', t: 'Agenten-Leiste und Figuren', map: ['agents'],
      s: 'Oben steht dein Team. Jede Figur zeigt, was ihr Agent gerade macht.',
      steps: [
        'Ruhig, etwas blass, Lämpchen grau: Der Agent hat gerade nichts zu tun.',
        'Bewegt sich, Lämpchen grün: Er arbeitet. ×2 heißt, zwei davon arbeiten gleichzeitig.',
        'Lämpchen in Bernstein bei Claude: Claude wartet auf deine Antwort oder Freigabe im Terminal.',
        'Rot gibt es nur bei einem Fehler: Dann leuchtet das Lämpchen im Tab rot, und über dem Terminal steht, was zu tun ist.',
        'Klick auf eine Figur zeigt ihr Team, ihr Postfach und ihre geplanten Aufgaben.',
      ],
      k: 'agent agenten figuren leuchten lämpchen punkt grau grün rot team arbeitet wartet freigabe fehler',
      show: [{ sel: '#agents', title: 'Dein Team', text: 'Grau heißt: Ruhe. Grün heißt: arbeitet. Bernstein bei Claude heißt: wartet auf dich. Klick auf eine Figur für mehr.' }],
      focus: { x: 80, y: 0, w: 206, h: 36 },
      scene: () => [
        chip('design', 'work', 'on'),
        chip('code', 'work', 'on2', 'x2'),
        chip('claude', 'wait', 'on2'),
      ],
    },
    {
      id: 'wer', g: 'team', t: 'Wer macht was im Team', map: ['agents'],
      s: 'Jeder Agent hat sein Fachgebiet. Claude als Projektleiter holt den passenden dazu, du kannst ihn auch direkt nennen.',
      steps: [
        'Design: alles Visuelle, mit eigenem Team für Typografie, Farbe, Layout, Logos, Bild/Foto (Freistellen, Retusche, Farbkorrektur, Druck- und Web-Ausgabe; mit der Brücke Flue auch in Photoshop 2027) und 3D (mit Blender). Fremde Logos baut es nie nach.',
        'Code: programmieren und Fehler beheben. SEO/GEO: Sichtbarkeit in Google und KI-Suchen.',
        'Redaktion: Texte und Lektorat. Research: Recherche und Fakten. QA: prüft, bevor etwas rausgeht.',
        'Video: Schnitt-Rhythmus, Komposition, Motion Design und Logo-Animation; mit der Brücke Flue auch in Premiere Pro, After Effects und Audition (immer mit einer Kopie des Projekts).',
        'Der Video-Agent denkt an die Rechte: Musik, Schriften, gefilmte Personen und die Kennzeichnung von KI-Inhalten. Mehr kann er mit den freiwilligen Video-Skills (siehe Anleitung).',
        'Direkt ansprechen: zum Beispiel „Lass Video einen 15-Sekunden-Clip für Instagram planen“.',
      ],
      k: 'wer macht was team agenten design 3d blender code seo redaktion research qa video schnitt film premiere after effects audition motion animation flue musik rechte',
      show: [{ sel: '#agents', title: 'Dein Team', text: 'Jede Figur ist ein Fachgebiet. Neu: Video mit Kopfhörern und Filmklappe.' }],
      focus: { x: 80, y: 0, w: 300, h: 200 },
      scene: () => [
        fig('redaktion', 'idle', 150, 150, 32), fig('design', 'idle', 196, 150, 32),
        fig('video', 'work', 250, 140, 40, 'in1'),
        box(232, 104, 76, 11, 'say', 'in2', 'Schnitt auf den Beat'),
        chip('video', 'work', 'on'),
      ],
    },
    {
      id: 'auftrag', g: 'team', t: 'Auftrag geben', map: ['order'],
      s: 'Für größere Aufgaben, bei denen mehrere Agenten zusammenarbeiten sollen.',
      steps: [
        'Klick oben rechts auf „Auftrag geben“ und beschreib, was du brauchst.',
        'Claude plant als Projektleiter, zeigt dir kurz den Plan und stellt dir am Anfang alle wichtigen Fragen auf einmal, jeweils mit Vorschlag. Nach deinen Antworten legt das Team los. Mit „mach du“ nimmt es die Vorschläge.',
        'Kleinigkeiten entscheidet das Team selbst. Danach wirst du nur gefragt, wenn es wichtig ist, etwa bei der Grundrichtung eines neuen Logos.',
        'Über dem Terminal zeigt ein Streifen den Fortschritt: grau erledigt, leuchtend in Agentenfarbe läuft gerade, orange wartet auf dich, gestrichelt wartet auf einen anderen Schritt. Ein Klick öffnet die Auftragsmappe.',
        'Das Team prüft sich gegenseitig und bessert nach, höchstens fünf Runden: QA sucht Fehler, ein unbeteiligter Agent schaut mit frischem Blick, ob es wirklich gut ist. Vor dem Veröffentlichen, Hochladen oder Verschicken fragt Claude dich immer.',
        'Für den Überblick übers ganze Projekt: Knopf „Ziele“ neben dem Projektnamen. Er zeigt alle Ziele als drehbaren 3D-Graph, grün jetzt machbar, orange wartet, grau erledigt. Hat ein Ziel eine Auftragsmappe, öffnet „Auftragsmappe öffnen“ sie direkt.',
        'Stecken in einem Auftrag etwa 5 oder mehr Ziele und hat das Projekt noch keinen Graphen, bietet Claude beim Plan an, einen anzulegen. Bei kleinen Aufträgen nicht.',
      ],
      k: 'auftrag projektleiter plan verteilen team qa prüfen mappe fortschritt streifen ziele graph 3d',
      show: [
        { sel: '#orderBtn', title: 'Auftrag geben', text: 'Hier beschreibst du einen größeren Auftrag. Claude plant und verteilt ihn.' },
        { sel: '#projectZiele', title: 'Ziele', text: 'Die Ziele des Projekts als 3D-Graph: grün jetzt machbar, orange wartet, grau erledigt.', missing: 'Der Ziele-Knopf erscheint neben dem Projektnamen, sobald ein Projekt offen ist.' },
      ],
      focus: { x: 120, y: 50, w: 240, h: 170 },
      scene: () => [
        fig('claude', 'work', 220, 62, 40, null),
        box(262, 66, 42, 34, 'card plan', 'in1', 'Plan\n1 Entwurf\n2 Umsetzen\n3 Prüfen'),
        fig('design', 'idle', 150, 160, 34, 'off'), fig('design', 'work', 150, 160, 34, 'on'),
        fig('code', 'idle', 223, 160, 34, 'off2'), fig('code', 'work', 223, 160, 34, 'on2'),
        fig('qa', 'idle', 296, 160, 34),
        box(164, 140, 12, 9, 'paper', 'move', null, [70, -60]),
        box(236, 140, 12, 9, 'paper', 'move2', null, [0, -60]),
        box(318, 158, 12, 12, 'check', 'pop', '✓'),
      ],
    },
    {
      id: 'ziele', g: 'team', t: 'Ziele-Graph', map: [],
      // Echtes Bild statt Pixel-Szene (dasselbe wie im README, erfundenes Beispielprojekt).
      bild: { src: 'bilder/ziele-graph.png', alt: 'Ziele-Graph eines Beispielprojekts: Kugeln, grün jetzt machbar, orange wartet, grau erledigt; rechts das angewählte Ziel mit seinen Bedingungen' },
      s: 'Der Überblick über ein ganzes Projekt: alle Ziele, woran man „fertig“ erkennt und was wovon abhängt, als drehbarer 3D-Graph.',
      steps: [
        'Öffne ein Projekt und klick auf den Knopf „Ziele“ neben dem Projektnamen. Auch im Agentur-Wissen gibt es „Ziele-Graph öffnen“.',
        'Hat das Projekt noch keine Ziele, klick auf „Ziele mit Claude anlegen“. Claude schreibt sie in die Datei .bertfinity/ziele.json im Projektordner, jedes Ziel mit prüfbaren Bedingungen.',
        'Jede Kugel ist ein Ziel, die Linien zeigen, was vorher fertig sein muss. Grün ist jetzt machbar, orange wartet auf ein anderes Ziel, grau ist erledigt. Mit „Gruppe“ statt „Zustand“ färbt der Graph nach Themen.',
        'Ziehen dreht den Graphen, Scrollen zoomt. Ein Klick auf eine Kugel oder ihren Namen zeigt rechts die Bedingungen, was vorher nötig ist und was darauf wartet. Der Knopf „Namen“ oben blendet die Namen an den Kugeln ein und aus.',
        '„Ziel entfernen …“ (rechts unten beim Ziel) nimmt ein Ziel nach einer Rückfrage aus dem Graphen. Dateien und Auftragsmappen bleiben, „Rückgängig“ holt es zurück.',
        '„Mit Claude weitermachen“ gibt Claude das Ziel: Es sieht sich die offenen Bedingungen an und schlägt den nächsten Schritt vor.',
        'Hat ein Ziel eine Auftragsmappe, öffnet „Auftragsmappe öffnen“ sie direkt. Mappen liegen nur auf deinem Mac; in einem geteilten Projekt sieht ein Kollege deshalb nur den Namen.',
        'Claude hakt erfüllte Bedingungen nach einem Auftrag selbst ab. Der Graph aktualisiert sich, solange er offen ist.',
      ],
      k: 'ziele ziel graph 3d namen beschriftung überblick projekt bedingungen abhängigkeiten machbar wartet erledigt fertig plan roadmap gruppe auftragsmappe',
      show: [{ sel: '#projectZiele', title: 'Ziele', text: 'Hier öffnest du den Ziele-Graphen des Projekts.', missing: 'Der Ziele-Knopf erscheint neben dem Projektnamen, sobald ein Projekt offen ist.' }],
      focus: { x: 120, y: 50, w: 240, h: 170 },
      scene: () => [
        fig('claude', 'work', 150, 150, 36, null),
        box(200, 60, 40, 20, 'card', 'in1', 'Logo ✓'),
        box(260, 100, 46, 20, 'card verdict', 'in1', 'Flyer'),
        box(200, 140, 46, 20, 'card', 'in1', 'Druck …'),
        box(318, 150, 12, 12, 'check', 'pop', '✓'),
      ],
    },
    {
      id: 'rat', g: 'team', t: 'Rat fragen', map: ['council'],
      s: 'Bei einer schwierigen Entscheidung beraten mehrere Stimmen und geben dir eine Empfehlung.',
      steps: [
        'Wähl oben rechts „Allgemein“ oder „Mein Team“.',
        'Allgemein: vier Stimmen (Architekt, Skeptiker, Pragmatiker, Kritiker) wägen deine Frage ab.',
        'Mein Team: alle deine Agenten sagen ihre Sicht, Claude fasst sie zusammen.',
        'Klick auf „Rat fragen“ und schreib deine Frage dazu.',
      ],
      k: 'rat fragen entscheidung council meinung allgemein mein team empfehlung',
      show: [
        { sel: '.council-mode', title: 'Allgemein oder Mein Team', text: 'Allgemein: vier feste Stimmen. Mein Team: deine Agenten.' },
        { sel: '#councilBtn', title: 'Rat fragen', text: 'Klick und schreib deine Frage dazu.' },
      ],
      focus: { x: 120, y: 50, w: 240, h: 170 },
      scene: () => [
        fig('research', 'idle', 146, 150, 32), fig('qa', 'idle', 192, 130, 32),
        fig('code', 'idle', 238, 130, 32), fig('redaktion', 'idle', 284, 150, 32),
        box(140, 128, 30, 11, 'say', 'in1', 'Zu teuer?'),
        box(186, 108, 34, 11, 'say', 'in2', 'Erst testen'),
        box(232, 108, 32, 11, 'say', 'in2', 'Geht schnell'),
        box(280, 128, 34, 11, 'say', 'in3', 'Klarer Text'),
        box(186, 192, 96, 16, 'card verdict', 'in4', 'Empfehlung: erst ein Test'),
      ],
    },
    {
      id: 'verwalten', g: 'team', t: 'Agenten verwalten', map: ['manage'],
      s: 'Stell dir dein Team zusammen: ausblenden, was du nicht brauchst, eigene Agenten dazu.',
      steps: [
        'Klick oben neben den Figuren auf „Team“.',
        'Blende eingebaute Agenten aus, die du nicht brauchst.',
        'Mit „+ Neuer Agent“ legst du einen eigenen an. Er bekommt eine eigene Figur und gehört zu „Mein Team“.',
        'Eigene Agenten kannst du mit Kollegen teilen: im Agentur-Wissen unter „Gemeinsam nutzen …“ den Haken „Eigene Agenten“ setzen. Dann hat jeder im Team dieselben (siehe „Wissen mit Kollegen teilen“).',
        'Dort schaltest du auch zwischen 3D-Figuren und Pixel-Figuren um.',
      ],
      k: 'agenten verwalten eigener neuer agent ausblenden farbe figuren pixel 3d team teilen kollegen gemeinsam',
      show: [{ sel: '#agentsManage', title: 'Team', text: 'Agenten verwalten: Team zusammenstellen, eigene Agenten anlegen, Figuren-Stil wählen.' }],
      focus: { x: 150, y: 0, w: 170, h: 40 },
      scene: () => [
        cur(296, 10),
        box(258, 4, 22, 26, 'chip new', 'pop', null, null, 'custom-green'),
      ],
    },
    {
      id: 'wissen', g: 'team', t: 'Agentur-Wissen', map: ['wissen'],
      s: 'Das Gedächtnis deines Teams: was für alle gilt und was jeder Agent dazugelernt hat.',
      steps: [
        'Der Knopf „Wissen“ oben (mit dem Buch) öffnet das Agentur-Wissen.',
        'Das Handbuch gilt für alle: wie gearbeitet wird und was dir gefällt. Jeder Agent hat dazu eigene Notizen.',
        'Nach Aufträgen schlägt das Team Lehren vor, Claude trägt sie ein. Du kannst alles lesen, ändern oder löschen.',
        'Das Handbuch bleibt kurz, wie eine Karte. Ausführliches zu einem Gebiet (z. B. Druck, Web, Fotos) legt Claude als Handbuch-Thema ab. Die Themen stehen in der Auswahl oben, Claude liest sie nur, wenn es in diesem Gebiet arbeitet.',
        'Wissens-Check: Claude prüft auf Knopfdruck oder jede Woche, was sich widerspricht, doppelt steht oder veraltet ist. Geändert wird nichts. Den Bericht findest du im Postfach von Claude, mit „Vorschläge durchgehen“ setzt ihr ihn gemeinsam um.',
        'Unten stehen die Auftragsmappen: die des offenen Projekts zuerst, die anderen eingeklappt unter „Andere Aufträge“. „Ziele-Graph öffnen“ zeigt die Ziele dieses Projekts.',
        'Keine Passwörter hineinschreiben: Der Text geht als Anweisung an Claude.',
        'Mit Kollegen teilen: „Gemeinsam nutzen …“ legt Kunden, Handbuch, Notizen und eigene Agenten in einen geteilten Ordner (OneDrive, Dropbox, iCloud, Nextcloud, Netzlaufwerk …). Wer dort nichts ändern soll, stellt „Nur lesen“ ein.',
      ],
      k: 'wissen handbuch notizen lernen lehren regeln vorlieben gedächtnis mappe gemeinsam teilen kollegen team cloud onedrive dropbox icloud nextcloud server netzlaufwerk thema themen wissens-check aufräumen widerspruch veraltet doppelt',
      show: [{ sel: '#wissenBtn', title: 'Wissen', text: 'Agentur-Wissen: Handbuch, Notizen der Agenten, Auftragsmappen und Kunden.' }],
      focus: { x: 170, y: 0, w: 210, h: 130 },
      scene: () => [
        cur(296, 24),
        box(228, 40, 124, 78, 'card book', 'in2', 'Handbuch'),
        line(236, 56, 90, 'in2'), line(236, 64, 104, 'in2'), line(236, 72, 70, 'in2'),
        fig('design', 'work', 178, 84, 30, 'in1'),
        box(236, 92, 96, 12, 'pill lesson', 'move2', 'Lehre: Robert mag viel Weißraum', [-40, 0]),
      ],
    },
    {
      id: 'kunden', g: 'team', t: 'Kunden', map: ['kunde'],
      s: 'Ein Kunde ist eine Marke. Wählst du ihn für einen Tab, halten sich alle an seine Farben und Schriften.',
      steps: [
        'Im Agentur-Wissen unter „Kunden“ legst du einen Kunden an.',
        'Zieh CD-Manual, Logos und Beispiele hinein und klick „Marke zusammenfassen“. Claude schreibt Farben, Schriften und Logo-Regeln kurz auf.',
        'Links bei „Kunde“ wählst du, für wen ein Tab arbeitet. Claude und die Agenten halten sich dann an die Marke.',
        'Der Kunde steht auch als kleines Schild im Tab, gestrichelt, wenn Bertfinity ihn am Ordner erkannt hat. Ein Klick aufs Schild öffnet die Kundenwahl.',
        'Bertfinity merkt sich den Kunden je Projektordner.',
      ],
      k: 'kunde kunden marke cd manual logo farben schriften corporate design zusammenfassen',
      show: [
        { sel: '#kundePick', title: 'Kunde dieses Tabs', text: 'Wähl hier, für wen dieser Tab arbeitet. „Kunden verwalten …“ öffnet das Agentur-Wissen.' },
        { sel: '.tab.on .tab-kunde:not([hidden])', title: 'Kunde im Tab', text: 'So siehst du an jedem Tab, für wen er arbeitet. Klick öffnet die Kundenwahl.', missing: 'Das Schild erscheint im Tab, sobald der Tab für einen Kunden arbeitet.' },
        { sel: '#wissenBtn', title: 'Kunden anlegen', text: 'Im Agentur-Wissen unter „Kunden“ legst du Marken an.' },
      ],
      focus: { x: 0, y: 34, w: 210, h: 110 },
      scene: () => [
        box(98, 56, 92, 58, 'card brand', 'in1', 'Marke: Bäckerei Huber'),
        box(104, 70, 12, 12, 'sw s1', 'in1'), box(120, 70, 12, 12, 'sw s2', 'in1'), box(136, 70, 12, 12, 'sw s3', 'in1'),
        box(104, 90, 30, 14, 'txt aa', 'in1', 'Aa'),
        box(20.5, 80, 61.5, 10, 'sel', 'on', 'Bäckerei Huber'),
        ring(R.kunde, 'glow'),
      ],
    },
    {
      id: 'teilen', g: 'team', t: 'Wissen mit Kollegen teilen', map: ['wissen'],
      s: 'Mehrere Kollegen können dieselben Kunden, dasselbe Handbuch, dieselben Notizen und dieselben eigenen Agenten nutzen. Freiwillig: Ohne Einstellung bleibt alles auf deinem Mac.',
      steps: [
        'Öffne das Agentur-Wissen (Knopf „Wissen“ oben) und klick auf „Gemeinsam nutzen …“.',
        'Wähl „Gemeinsamer Ordner“ und dann einen Ordner, den alle sehen: OneDrive, Dropbox, Google Drive, iCloud Drive, Nextcloud, Synology oder ein Netzlaufwerk. Ein eigener Server geht auch, wenn er im Finder als Ordner erscheint.',
        'Hak an, was geteilt wird: Kunden, Handbuch, Notizen der Agenten, eigene Agenten. Auftragsmappen bleiben immer auf deinem Mac.',
        'Eigene Agenten: Alle im Team haben dieselben selbst angelegten Agenten in der Leiste. Jeder nutzt sie mit seinem eigenen Claude-Konto, auf seinem eigenen Mac. Deine bisherigen eigenen Agenten legt Bertfinity solange beiseite; schaltest du das Teilen aus, sind sie wieder da.',
        'Jeder Kollege wählt in seinem Bertfinity denselben Ordner. Wer nichts ändern soll, stellt „Nur lesen“ ein oder bekommt den Ordner nur mit Leserecht geteilt.',
        'Tipp: In OneDrive und iCloud den Ordner auf „Immer auf diesem Gerät behalten“ stellen. Meldet Bertfinity eine Konfliktkopie, haben zwei gleichzeitig geschrieben: Übernimm, was fehlt, und wirf die Kopie weg.',
      ],
      k: 'teilen gemeinsam kollegen team firma eigene agenten cloud onedrive dropbox google drive icloud nextcloud synology server netzlaufwerk smb webdav ordner nur lesen konflikt',
      show: [{ sel: '#wissenBtn', title: 'Agentur-Wissen', text: 'Hier öffnest du das Agentur-Wissen. Oben im Dialog steht, wo es liegt, und „Gemeinsam nutzen …“ richtet den geteilten Ordner ein.' }],
      focus: { x: 150, y: 0, w: 210, h: 128 },
      scene: () => [
        cur(296, 24),
        box(216, 40, 76, 30, 'cloud', 'in1', 'Gemeinsamer Ordner'),
        box(160, 84, 56, 38, 'card', 'in1', 'Dein Mac'),
        fig('design', 'work', 176, 96, 20, 'in1'),
        box(292, 84, 56, 38, 'card', 'in2', 'Kollege'),
        fig('redaktion', 'idle', 312, 93, 16, 'in2'),
        box(238, 56, 32, 10, 'pill', 'move', 'Marke', [-56, 38]),
        box(304, 72, 32, 10, 'pill', 'move2', 'Agent', [-66, -16]),
        box(298, 111, 44, 8, 'pill lesson', 'in4', 'nur lesen'),
      ],
    },
    {
      id: 'aufgaben', g: 'auto', t: 'Geplante Aufgaben', map: ['agents'],
      s: 'Agenten erledigen Dinge regelmäßig im Hintergrund, zum Beispiel jeden Montag einen Bericht.',
      steps: [
        'Klick auf einen Agenten, dann auf „+ Aufgabe hinzufügen“.',
        'Schreib, was er tun soll, und wähl Uhrzeit und Tage oder einmalig ein Datum.',
        'Die Aufgabe läuft auch, wenn Bertfinity geschlossen ist. Der Mac muss dafür eingeschaltet sein.',
        '▶ startet sie sofort, ■ stoppt einen laufenden Durchgang. Bei Claude kannst du „Als Auftrag ausführen“ anhaken.',
        'Darf die Aufgabe Dateien ändern, kannst du zusätzlich „Im geschützten Modus laufen“ anhaken (freiwillig, sonst wie bisher). Befehle dürfen dann nur im Projektordner schreiben, nicht ins Internet und nicht an die üblichen Ablagen für Zugangsdaten (z. B. SSH-Schlüssel). Recherche im Web geht weiter. Programme installieren, git push oder Hochladen per Befehl gehen dann nicht.',
      ],
      k: 'aufgabe aufgaben geplant zeitplan regelmäßig täglich montag uhrzeit automatisch hintergrund stoppen geschützt geschützter modus sandbox sicherheit sicher',
      show: [{ sel: '#agents', title: 'Klick auf einen Agenten', text: 'Im aufgeklappten Fenster stehen seine geplanten Aufgaben und „+ Aufgabe hinzufügen“.' }],
      focus: { x: 140, y: 0, w: 200, h: 132 },
      scene: () => [
        cur(220, 16, 'click', [40, 40]),
        box(174, 36, 120, 82, 'popbox', 'in2'),
        box(180, 42, 60, 6, 'txt b', 'in2', 'Geplante Aufgaben'),
        box(180, 54, 80, 6, 'txt amber', 'in2', 'Mo 08:00 · täglich'),
        line(180, 63, 90, 'in2'), line(180, 69, 70, 'in2'),
        box(266, 54, 20, 18, 'play', 'in2', '▶'),
        box(180, 98, 108, 13, 'add', 'in3', '+ Aufgabe hinzufügen'),
        box(276, 84, 14, 14, 'clock', 'in3'),
        chip('research', 'work', 'on2'),
      ],
    },
    {
      id: 'postfach', g: 'auto', t: 'Postfach', map: ['agents'],
      s: 'Wenn ein Agent eine Aufgabe erledigt hat, liegt sein Bericht in seinem Postfach.',
      steps: [
        'Eine Zahl auf der Figur zeigt neue Berichte.',
        'Klick auf die Figur und dann auf den Bericht, um ihn zu lesen.',
        '„wartet auf dein OK“: Ein Auftrag hält an und braucht deine Entscheidung.',
        'Lehren aus einem Auftrag übernimmst du mit „Übernehmen“ ins Agentur-Wissen oder lässt sie mit „Verwerfen“ weg.',
      ],
      k: 'postfach bericht berichte mail brief nachricht ok freigabe lehren übernehmen',
      show: [{ sel: '#agents', title: 'Postfach', text: 'Eine Zahl auf einer Figur heißt: neuer Bericht. Klick auf die Figur zum Lesen.' }],
      focus: { x: 140, y: 0, w: 200, h: 132 },
      scene: () => [
        box(214, 10, 14, 10, 'letter', 'move', null, [120, 40]),
        box(225, 3, 8, 8, 'badge', 'pop', '1'),
        box(174, 36, 120, 60, 'popbox', 'in4'),
        box(180, 42, 40, 6, 'txt b', 'in4', 'Postfach'),
        box(180, 54, 100, 14, 'mailrow', 'in4', 'Wochenbericht Research'),
        box(180, 72, 100, 8, 'txt amber', 'in4', 'wartet auf dein OK'),
      ],
    },
    {
      id: 'spozfinder', g: 'mehr', t: 'Spozfinder', map: ['tree'],
      s: 'Mit Spozfinder zeigst du Projekte und lädst Dateien auf deinen Server. Spozfinder ist freiwillig.',
      steps: [
        'Neben dem Projektnamen zeigt der Ordner-Knopf das Projekt in Spozfinder.',
        'Der Wolken-Knopf lädt gewählte Dateien über Spozfinder auf deinen Server. Spozfinder fragt vorher immer nach.',
        'Rechtsklick auf eine Datei im Projektbaum zeigt sie in Spozfinder. Im Ausgabefeld sind Dateinamen in Claudes Antworten anklickbar.',
        'Du kannst Claude auch sagen: „Lad den Ordner dist auf meinen Server.“ Passwörter bleiben in Spozfinder, Claude sieht sie nie.',
      ],
      k: 'spozfinder server hochladen upload ftp sftp veröffentlichen zeigen finder wolke',
      show: [
        { sel: '#projectReveal', title: 'In Spozfinder zeigen', text: 'Öffnet das Projekt in Spozfinder.', missing: 'Die Spozfinder-Knöpfe erscheinen neben dem Projektnamen, sobald ein Projekt offen ist.' },
        { sel: '#projectUpload', title: 'Auf Server hochladen', text: 'Dateien wählen, Spozfinder fragt vor dem Hochladen nach.', missing: 'Der Wolken-Knopf erscheint neben dem Projektnamen, sobald ein Projekt offen ist.' },
      ],
      focus: { x: 0, y: 50, w: 250, h: 150 },
      scene: () => [
        ring({ x: 72, y: 94, w: 8, h: 7 }, 'glow', 2),
        box(150, 66, 70, 34, 'cloud', 'in1', 'Server'),
        box(170, 80, 12, 14, 'file', 'move', null, [-140, 30]),
        box(186, 80, 12, 14, 'file', 'move2', null, [-150, 40]),
        box(210, 90, 12, 12, 'check', 'in4', '✓'),
      ],
    },
    {
      id: 'spozfont', g: 'mehr', t: 'Spozfont', map: ['composer'],
      s: 'Claude kann über Spozfont nachsehen, welche Schriften du hast, und sie für dich aktivieren.',
      steps: [
        'Frag Claude zum Beispiel: „Welche Schriften braucht diese InDesign-Datei?“ oder „Hab ich die Futura?“',
        'Claude sieht in Spozfont nach, welche Schriften vorhanden, aktiv oder fehlend sind.',
        'Aktiviert wird nur, wenn du es im Spozfont-Fenster bestätigst. Braucht Spozfont ab Version 1.2.',
      ],
      k: 'spozfont schrift schriften font fonts aktivieren indesign fehlen',
      show: [{ sel: '#composer', title: 'Einfach fragen', text: 'Frag Claude hier nach deinen Schriften.', missing: 'Für Spozfont gibt es keinen eigenen Knopf: Du fragst Claude einfach im Gespräch. Das Eingabefeld erscheint, sobald Claude läuft.' }],
      focus: { x: 120, y: 50, w: 240, h: 170 },
      scene: () => [
        box(160, 70, 160, 13, 'bubble', 'in1', 'Welche Schriften braucht die Datei?'),
        box(150, 98, 54, 56, 'font', 'in2', 'Aa'), box(150, 142, 54, 8, 'txt c', 'in2', 'Futura'),
        box(212, 98, 54, 56, 'font serif', 'in2', 'Aa'), box(212, 142, 54, 8, 'txt c', 'in2', 'Garamond'),
        box(274, 98, 54, 56, 'font grot', 'in2', 'Aa'),
        box(274, 98, 54, 56, 'font grot active', 'on2', 'Aa'), box(274, 142, 54, 8, 'txt c', 'in2', 'Neue Haas'),
        box(306, 92, 12, 12, 'check', 'on2', '✓'),
      ],
    },
    {
      id: 'lightroom', g: 'mehr', t: 'Lightroom Classic verbinden', map: [],
      s: 'Mit der Bertfinity Fotobrücke arbeitet Claude in deinem Katalog von Adobe® Lightroom® Classic: suchen, Fotos ansehen, und wenn du es erlaubst auch entwickeln, verschlagworten und exportieren. Standardmäßig ist sie aus.',
      steps: [
        'Menü „Bertfinity“ > „Lightroom Classic verbinden …“. Dort stehen auch Datenschutz-Hinweise: Was Claude liest (Vorschauen, Ort, Stichwörter), geht an Anthropic. Kundenfotos nur mit Einverständnis.',
        'Klick auf „Plugin in Lightroom installieren“, dann Lightroom Classic neu starten und das Fenster einmal nach vorn holen. Danach in Bertfinity einen neuen Tab öffnen.',
        'Zuerst darf Claude nur lesen. Änderungen schlägt es als Vorgabe oder in Schritten vor.',
        'Mit dem Häkchen „Ändern erlauben“ darf Claude Bewertungen, Stichwörter, Sammlungen, Entwicklung und Masken ändern. Vorher sichert Bertfinity den Katalog (Lightroom muss dafür beendet sein). Danach einen neuen Tab öffnen: Erst dort bekommt Claude die Werkzeuge zum Ändern.',
        'Beim ersten Ändern fragt Lightroom Classic in einem Fenster, ob Bertfinity darf. Klick auf „Erlauben“ und sag Claude „ok“, dann macht es weiter.',
        'Dann sagst du einfach, was du willst, zum Beispiel: „Mach aus dem ausgewählten Foto ein schönes Porträt“ oder „Exportier die 5-Sterne-Fotos als JPEG fürs Web“. Claude legt vorher einen Schnappschuss an. Zurück kommst du im Modul Entwickeln unter „Schnappschüsse“.',
        'Mit „Löschen erlauben“ (nur zusammen mit „Ändern“) darf Claude auch Fotos aus dem Katalog entfernen, Stichwörter von Fotos nehmen, Sammlungen, Schnappschüsse und Masken löschen, die Entwicklung zurücksetzen und Rückgängig machen. Vor jedem einzelnen Löschen zeigt Lightroom, was weg soll; nur „Löschen“ führt es aus.',
        'Immer gesperrt: Bilddateien löschen oder überschreiben. Exporte landen nur in Bilder › „Bertfinity Export“. „Ausschalten“ legt das Plugin in den Papierkorb.',
      ],
      k: 'lightroom classic adobe foto fotos katalog bilder raw entwickeln stichwörter bewertung fotobrücke plugin vorgabe preset export porträt maske schnappschuss erlauben löschen entfernen virtuelle kopie zurücksetzen',
      show: [{ sel: '#composer', title: 'Einfach sagen, was du willst', text: 'Eingerichtet wird die Fotobrücke im Menü „Bertfinity“ > „Lightroom Classic verbinden …“. Danach schreibst du hier zum Beispiel: „Mach das ausgewählte Foto heller und wärmer.“', missing: 'Eingerichtet wird die Fotobrücke im Menü „Bertfinity“ > „Lightroom Classic verbinden …“. Danach sagst du Claude im Gespräch, was es in Lightroom tun soll. Das Eingabefeld erscheint, sobald Claude läuft.' }],
      focus: { x: 150, y: 60, w: 180, h: 150 },
      scene: () => [
        box(150, 70, 120, 60, 'card', 'in1', 'Fotobrücke\n● Lesen\n○ Ändern'),
      ],
    },
    {
      id: 'blender', g: 'mehr', t: '3D mit Blender', map: [],
      s: 'Mit Blender (kostenlos) baut Claude 3D-Logos, Produkte, Animationen und kurze Filme. Das übernimmt der 3D-Gestalter im Design-Team.',
      steps: [
        'Installiere Blender von blender.org in den Ordner „Programme“. Mehr braucht es für Bilder und Filme nicht: Claude rechnet sie im Hintergrund.',
        'Sag, was du willst, zum Beispiel: „Mach aus unserem Logo eine 5-Sekunden-Animation in 3D.“ Du bekommst zuerst Probebilder, das lange Rechnen kommt danach.',
        'Ein Film rechnet oft eine halbe Stunde oder länger. Du kannst dabei weiterarbeiten.',
        'Willst du zusehen und selbst mitarbeiten, richte den Connector ein: Menü „Bertfinity“ > „Blender verbinden …“ (Blender ab 5.1, vorher beenden). Danach in Blender einmal „Allow Online Access“ einschalten und in Bertfinity einen neuen Tab öffnen.',
        'Über den Connector kann Claude in Blender alles ausführen, was ein Skript kann. Speichere deine Szene vorher, und schließ Blender, wenn du es nicht brauchst.',
        'Geplante Aufgaben können auch 3D, wenn sie Dateien ändern dürfen. Schreib „3D“ in die Aufgabe, dann bekommt sie bis zu einer Stunde Zeit. Plane kleine Sachen.',
      ],
      k: '3d blender animation film rendern logo schrift produkt modell haare fell licht kamera connector glb stl 3d-druck verbinden',
      show: [{ sel: '#composer', title: 'Einfach sagen, was du willst', text: 'Zum Beispiel: „Mach aus unserem Logo eine 5-Sekunden-Animation in 3D.“', missing: 'Das Eingabefeld erscheint, sobald Claude läuft. Dann schreibst du zum Beispiel: „Mach aus unserem Logo eine 5-Sekunden-Animation in 3D.“' }],
      focus: { x: 150, y: 60, w: 180, h: 150 },
      scene: () => [
        fig('design', 'work', 170, 140, 40, 'in1'),
        box(206, 82, 96, 40, 'card', 'in2', '3D-Logo\nBild 48 von 120'),
      ],
    },
    {
      id: 'schnittstelle', g: 'mehr', t: 'Schnittstelle für Kollegen', map: [],
      s: 'Kollegen lesen mit ihrem eigenen Claude Code oder Cursor dein Agentur-Wissen und legen dir Aufträge in eine Liste. Solange du sie nicht einschaltest, ist sie aus.',
      steps: [
        'Menü „Bertfinity“ > „Schnittstelle für Kollegen …“: Wähl, was Kollegen lesen dürfen, und klick auf „Probe starten“. Das gilt erst nur auf diesem Mac.',
        'Trag eine Person ein und schick ihr die Einrichtung und den Schlüssel. Beides fügt sie auf ihrem Mac im Programm „Terminal“ ein.',
        'Mit „Für Kollegen öffnen …“ kommen sie im Büronetz herein, mit „Wieder zusperren“ nicht mehr. In einem anderen Netz macht Bertfinity von selbst wieder zu.',
        'Unter „Aufträge“ startet nichts von selbst. „In Claude öffnen“ setzt den Text nur ins Eingabefeld, absenden musst du.',
        'Unter „Vorschläge“ liegen Lehren von Kollegen. Sie gelten erst nach „Ins Wissen eintragen“.',
        'Bertfinity muss offen und der Mac wach sein. „Sperren“ nimmt einer Person den Zugang sofort.',
        'Noch in Erprobung: Getestet ist sie bisher nur auf einem Mac mit Claude Code, noch nicht mit mehreren Macs im Büronetz und nicht mit Cursor.',
      ],
      k: 'schnittstelle kollegen mcp server cursor claude code zugang schlüssel netz büro büronetz auftragsliste auftrag aufträge vorschlag lehre teilen sperren verbinden team',
      show: [],
      focus: { x: 150, y: 60, w: 180, h: 150 },
      scene: () => [
        box(196, 76, 64, 40, 'card', 'in1', 'Dein Wissen'),
        box(284, 70, 56, 34, 'card', 'in2', 'Anna'),
        box(284, 112, 56, 34, 'card', 'in3', 'Ben'),
        box(216, 100, 36, 10, 'pill', 'move', 'Marke', [70, -10]),
        box(284, 132, 40, 10, 'pill', 'move2', 'Auftrag', [-70, -20]),
      ],
    },
    {
      id: 'spenden', g: 'mehr', t: 'Über Bertfinity und Spendenwand', map: [],
      s: 'Bertfinity ist kostenlos. Wer Danke sagen mag, spendet für einen guten Zweck seiner Wahl.',
      steps: [
        'Klick oben links auf das Bertfinity-Logo (oder Menü „Bertfinity“ > „Über Bertfinity“).',
        'Unten steht der Knopf „Auf der Spendenwand eintragen“. Er öffnet die Spendenwand auf GitHub im Browser.',
        'Dort schreibst du, wofür du gespendet hast. Das Geld geht nie an Bertfinity, sondern direkt an deinen guten Zweck.',
        'Ab und zu erinnert ein kleiner Hinweis beim Start daran. Mit „Nicht mehr fragen“ ist er für immer weg.',
      ],
      k: 'über bertfinity logo spende spenden spendenwand guter zweck danke github version',
      show: [{ sel: '#brand', title: 'Über Bertfinity', text: 'Klick aufs Logo: Version, Infos und die Spendenwand.' }],
      focus: { x: 0, y: 0, w: 200, h: 120 },
      scene: () => [
        cur(40, 17),
        box(150, 70, 120, 60, 'card', 'in1', 'Über Bertfinity\n…\n💚 Spendenwand'),
      ],
    },
    {
      id: 'updates', g: 'mehr', t: 'Updates', map: [],
      s: 'Bertfinity hält sich selbst aktuell. Du entscheidest, wann eine neue Version kommt.',
      steps: [
        'Einmal am Tag schaut Bertfinity auf GitHub nach einer neuen Version und fragt dich, ob es sie einspielen soll.',
        'Von Hand: Menü „Bertfinity“ > „Bertfinity updaten …“. Dort schaltest du das automatische Suchen auch ab.',
        'Ein Klick auf „Jetzt aktualisieren“ genügt: Bertfinity lädt die neue Version, prüft sie, legt die alte App in den Papierkorb und startet neu.',
        'Liegt Bertfinity nicht im Ordner „Programme“ oder darf es dort nichts ändern, legt es die neue Version nach „Programme“ oder in den Programme-Ordner deines Benutzers. Öffne es danach von dort.',
        'Meldet macOS, dass Bertfinity keine Apps ändern darf: Systemeinstellungen > Datenschutz & Sicherheit > App-Verwaltung, Bertfinity einschalten und noch einmal versuchen.',
        'Welche Version du hast, zeigt Menü „Bertfinity“ > „Über Bertfinity“.',
      ],
      k: 'update updates updaten version neu app-verwaltung programme aktualisieren github menü über about info',
      show: [],
      focus: { x: 150, y: 60, w: 180, h: 150 },
      scene: () => [
        box(214, 112, 52, 52, 'appicon', 'in1', 'B'),
        box(230, 80, 20, 20, 'pkg', 'move', null, [0, -60]),
        box(256, 106, 22, 11, 'badge wide', 'pop', 'neu'),
      ],
    },
    {
      id: 'rueckfragen', g: 'mehr', t: 'Rückfragen von Claude', map: [],
      s: 'Du bestimmst, wie viel Claude allein entscheidet und wann es dich vorher fragt.',
      steps: [
        'Menü „Bertfinity“ > „Rückfragen von Claude“.',
        '„Automatisch entscheiden“: wie bisher. Claude arbeitet so, wie es eingestellt ist, und sperrt Riskantes selbst.',
        '„Bei heiklen Befehlen fragen“: Bei den üblichen Befehlen zum Löschen, Hochladen, Veröffentlichen (git push, Releases), bei sudo und beim Senden oder Löschen von E-Mails fragt Claude dich vorher. Du antwortest im Terminal mit einer Taste. Eine feste Sperre ist das nicht: Ausgefallene Schreibweisen eines Befehls erkennt die Liste nicht.',
        '„Bei Befehlen fragen“: Dateien ändern und lesen darf Claude ohne Frage, andere Befehle musst du erlauben. Was du früher mit „nicht mehr fragen“ erlaubt hast, bleibt erlaubt.',
        'Die Wahl gilt, sobald Claude im Tab neu startet. Geplante Aufgaben sind nicht betroffen.',
      ],
      k: 'rückfrage fragen erlauben auto modus automatisch sperre gesperrt blockiert berechtigung erlaubnis heikel löschen',
      show: [],
      focus: { x: 150, y: 60, w: 180, h: 150 },
      scene: () => [
        box(150, 70, 120, 60, 'card', 'in1', 'Darf ich?\nrm alt.txt\n✓ Ja   ✗ Nein'),
      ],
    },
    {
      id: 'mitteilungen', g: 'mehr', t: 'Mitteilungen und Fehler', map: ['tabs'],
      s: 'Arbeitest du in einem anderen Programm, sagt Bertfinity Bescheid, wenn Claude fertig ist oder dich braucht.',
      steps: [
        'Liegt Bertfinity nicht vorn, kommt eine Mitteilung von macOS, sobald Claude in einem Tab fertig ist, auf deine Freigabe oder Antwort wartet oder mit einem Fehler abbricht. Darin steht der Name des Tabs.',
        'Ein Klick auf die Mitteilung holt Bertfinity nach vorn und öffnet den richtigen Tab.',
        'Die Zahl am Bertfinity-Symbol im Dock zählt die Tabs, die du dir noch nicht angesehen hast. Schaust du sie an, verschwindet sie.',
        'Ein- und ausschalten: Menü „Bertfinity“ > „Mitteilungen“. Dort gibt es auch einen Ton (anfangs aus) und die Zahl am Dock.',
        'Bricht Claude mit einem Fehler ab, leuchtet das Lämpchen im Tab rot, und über dem Terminal steht auf Deutsch, was los ist und was hilft, zum Beispiel /login, wenn die Anmeldung abgelaufen ist.',
        'Startet Claude in einem Tab nicht, fügt Bertfinity nichts ein und sagt es dir an derselben Stelle. Das Terminal kannst du immer normal benutzen.',
      ],
      k: 'mitteilung mitteilungen benachrichtigung bescheid fertig wartet dock zahl ton fehler login anmeldung abgelaufen limit überlastet rot',
      show: [
        { sel: '#tabs', title: 'Tabs', text: 'Lämpchen im Tab: grün arbeitet, bernsteinfarben wartet auf dich, rot nach einem Fehler.' },
        { sel: '#tabNote:not([hidden])', title: 'Hinweis', text: 'Hier steht, was los ist und was hilft.', missing: 'Dieser Hinweis erscheint über dem Terminal, wenn Claude mit einem Fehler abbricht oder nicht startet.' },
      ],
      focus: { x: 150, y: 40, w: 220, h: 160 },
      scene: () => [
        box(214, 112, 52, 52, 'appicon', 'in1', 'B'),
        box(256, 106, 14, 11, 'badge', 'pop', '2'),
        box(180, 60, 120, 26, 'card', 'in2', 'Bertfinity · Sommerkampagne\nClaude ist fertig.'),
      ],
    },
    {
      id: 'tipps', g: 'mehr', t: 'Tastenkürzel und Tipps', map: ['help'],
      s: 'Die wichtigsten Abkürzungen auf einen Blick.',
      steps: [],
      keys: [
        ['⌘ ?', 'Diese Hilfe öffnen und schließen'],
        ['⌘ T', 'Neuer Tab'],
        ['⌘ W', 'Tab schließen'],
        ['⌘ 1 … 9', 'Zu einem Tab springen'],
        ['⌘ ⇧ ] / ⌘ ⇧ [', 'Nächster oder vorheriger Tab'],
        ['→ oder Tab', 'Blassen Vorschlag im Eingabefeld übernehmen'],
        ['Esc', 'Hilfe, Rundgang und Dialoge schließen'],
        ['⌘ + / ⌘ –', 'Alles größer oder kleiner'],
      ],
      k: 'tastenkürzel kürzel shortcut taste tipps cmd befehl esc',
      show: [{ sel: '#helpBtn', title: 'Hilfe', text: 'Hier oben findest du die Hilfe jederzeit wieder, oder mit ⌘?.' }],
      focus: { x: 140, y: 60, w: 200, h: 150 },
      scene: () => [
        box(186, 112, 34, 34, 'key', 'press', '⌘'),
        box(226, 112, 34, 34, 'key', 'press2', '?'),
        box(266, 116, 26, 26, 'helpdot', 'pop', '?'),
      ],
    },
  ];
  const byId = Object.fromEntries(T.map((t) => [t.id, t]));

  // Rundgang für Einsteiger: die wichtigsten Stellen der Reihe nach.
  const TOUR = [
    { sel: '#dropzone', title: 'Hier fängt alles an', text: 'Zieh einen Projektordner hierher oder klick und wähl ihn aus. Claude startet dann in diesem Ordner, jedes Projekt in einem eigenen Tab.' },
    { sel: '#recentPick', title: 'Zuletzt', text: 'Hier stehen die zuletzt geöffneten Projekte. Eins wählen, und Claude startet wieder dort.' },
    { sel: '#tabs', title: 'Tabs', text: 'Jeder Tab ist ein eigenes Projekt. Das Lämpchen leuchtet grün, solange Claude arbeitet, bernsteinfarben, wenn Claude auf dich wartet, rot nach einem Fehler. Nach einem Neustart kommen deine Tabs mit ihren Gesprächen zurück.' },
    { sel: '.tab.on .tab-hist:not([hidden])', title: 'Frühere Gespräche', text: 'Die Sprechblase im Tab zeigt die letzten Gespräche dieses Projekts. Ein Klick setzt eins fort.' },
    { sel: '#kundePick', title: 'Für welchen Kunden?', text: 'Wähl hier, für wen dieser Tab arbeitet. Claude und die Agenten kennen dann die Marke des Kunden: Farben, Schriften, Tonfall.' },
    { sel: '#tree', title: 'Deine Dateien', text: 'Hier siehst du, was im Projekt liegt, mit kleinen Vorschaubildern. Leertaste zeigt eine Datei groß, Doppelklick öffnet sie. Was Claude neu macht, bekommt einen Punkt. An Claude gibst du eine Datei mit der kleinen Sprechblase rechts in der Zeile.' },
    { sel: '#projectReveal, #projectUpload', title: 'Spozfinder', text: 'Der Ordner-Knopf zeigt das Projekt in Spozfinder, die Wolke lädt Dateien auf deinen Server. Spozfinder fragt vor dem Hochladen immer nach, Passwörter sieht Claude nie.' },
    { sel: '#agents', title: 'Dein Team', text: 'Jede Figur ist ein Agent. Grau heißt Ruhe, grün heißt: Sie arbeitet. Bernstein bei Claude heißt: Claude wartet auf dich. Klick auf eine Figur für Postfach und geplante Aufgaben.' },
    { sel: '#composerToggle, #chatToggle', title: 'Eingabefeld und Ausgabefeld', text: 'Eingeschaltet schreibst du unten in ein Feld und liest Claudes Antworten wie in einem Chat. Ausgeschaltet siehst du das reine Terminal.' },
    { sel: '#orderBtn', title: 'Auftrag geben', text: 'Für größere Aufgaben: Claude plant als Projektleiter, verteilt an die Agenten und lässt prüfen. Vor dem Veröffentlichen fragt Claude dich immer.' },
    { sel: '.council-mode, #councilBtn', title: 'Rat fragen', text: 'Bei schwierigen Entscheidungen beraten mehrere Stimmen. „Allgemein“ sind vier feste Stimmen, „Mein Team“ sind deine Agenten.' },
    { sel: '.agent-tools', title: 'Team und Wissen', text: 'Mit „Team“ stellst du dein Team zusammen. „Wissen“ ist das Agentur-Wissen: Handbuch, Notizen und deine Kunden mit ihren Marken. Dort lässt du Claude auch jede Woche prüfen, was sich widerspricht oder veraltet ist.' },
    { sel: '#wissenBtn', title: 'Mit Kollegen teilen', text: 'Arbeitet ihr zu mehreren? Im Agentur-Wissen legt „Gemeinsam nutzen …“ Kunden, Handbuch, Notizen und eigene Agenten in einen geteilten Ordner, zum Beispiel in OneDrive, Dropbox, Nextcloud oder auf einem Netzlaufwerk. Ohne Einstellung bleibt alles auf deinem Mac.' },
    { sel: '.sidebar.right', title: 'Skills', text: 'Fachwissen und Abläufe, die Claude mitbringt. Ein Klick setzt einen Skill ins Eingabefeld.' },
    { sel: '#usage', title: 'Nutzungslimit', text: 'Wie viel von deinem Claude-Abo verbraucht ist: oben die laufende Sitzung, unten die Woche. Rot wird es ab 90 Prozent.' },
    { sel: '#composer, #terminal', title: 'Lightroom Classic', text: 'Claude kann auch in Lightroom arbeiten. Für Adobe® Lightroom® Classic richtest du im Menü „Bertfinity“ > „Lightroom Classic verbinden …“ die Fotobrücke ein. Dann sagst du einfach: „Mach das ausgewählte Foto heller“ oder „Exportier die Auswahl fürs Web“. Gelöscht wird dort nie etwas.' },
    { sel: '#memoryBtn', title: 'Stand merken', text: 'Bevor du Schluss machst: Claude schreibt den Stand auf. Später sagst du einfach „weiter“.' },
    { sel: '#browserBtn, #desktopBtn, #phoneBtn', title: 'Browser, Claude Desktop und iPhone', text: '„Browser öffnen“ gibt Claude ein Chrome-Fenster, das es selbst steuern kann. „Claude Desktop“ gibt das Gespräch an die Claude-App weiter. „Am iPhone“ führt das Gespräch unterwegs in der Claude-App weiter.' },
    { sel: '#codexBtn', title: 'Mit Codex weiter', text: 'Ist Claudes Limit erreicht, macht Codex von OpenAI in einem neuen Tab weiter. Braucht Codex und ein ChatGPT-Konto. Zurück geht es mit demselben Knopf.' },
    { sel: '#brand', title: 'Über Bertfinity', text: 'Ein Klick aufs Logo zeigt Version, Updates und die Spendenwand. Bertfinity ist kostenlos.' },
    { sel: '#helpBtn', title: 'Hier findest du alles wieder', text: 'Hinter dem Fragezeichen steckt die Hilfe mit allen Themen, oder du drückst ⌘?. Viel Spaß!' },
  ];

  // ---------- Bühne (Mini-Bertfinity) ----------
  // Zeichnet die Karte der App in ein 480 × 270 großes Feld; Darsteller kommen in dieselbe Ebene.
  function drawMini(mini) {
    const add = (cls, x, y, w, hh, text) => { const e = at(h('div', 'm ' + cls, text), x, y, w, hh); mini.append(e); return e; };
    add('m-top', 0, 0, 480, 34);
    add('m-brand', 12, 13, 60, 8).innerHTML = 'Bert<span>finity</span>';
    for (const [id, name, x] of CHIPS) {
      const c = add('m-chip', x, 4, 22, 26);
      c.dataset.fig = id;
      c.append(pix(id), h('span', 'm-chip-name', name));
    }
    add('m-div', 110, 9, 0.6, 16);
    add('m-circ word', 285, 4, 23, 11, 'Team');
    add('m-circ word', 285, 18, 23, 11, 'Wissen');
    add('m-order', 321, 10, 42, 14, 'Auftrag geben');
    add('m-mode', 367, 10, 46, 14).innerHTML = '<b>Allgemein</b> Mein Team';
    add('m-rat', 417, 10, 40, 14, 'Rat fragen');
    add('m-circ m-help', 464, 11, 12, 12, '?');
    add('m-left', 0, 34, 88, 236);
    add('m-drop', 6, 40, 76, 34, 'Projekt hierher ziehen');
    add('m-kunde', 6, 78, 76, 10).innerHTML = '<span>Zuletzt</span><i>Letzte Projekte …</i>';
    add('m-kunde', 6, 91, 76, 10).innerHTML = '<span>Kunde</span><i>Automatisch</i>';
    add('m-ln w', 8, 106, 36, 3);
    add('m-ico', 64, 105, 6, 5); add('m-ico cloud', 73, 105, 6, 5);
    for (let i = 0; i < 6; i++) {
      add('m-thumb' + (i === 1 ? ' img' : ''), 9, 113 + i * 8, 4, 4);
      add('m-ln', 16, 114 + i * 8, [42, 34, 50, 28, 38, 32][i], 2.5);
    }
    add('m-btn big', 6, 206, 76, 16, 'Stand merken');
    add('m-btn', 6, 225, 76, 9, 'Browser öffnen');
    add('m-btn', 6, 236, 76, 9, 'Claude Desktop');
    add('m-btn', 6, 247, 76, 9, 'Am iPhone');
    add('m-btn', 6, 258, 76, 9, 'Mit Codex weiter');
    add('m-tabline', 88, 48.5, 292, 0.6);
    add('m-tab', 92, 37, 48, 11.5, 'Terminal');
    add('m-plus', 144, 37, 10, 10, '+');
    add('m-tog', 298, 38, 38, 8).innerHTML = 'Eingabefeld <i></i>';
    add('m-tog', 340, 38, 38, 8).innerHTML = 'Ausgabefeld <i></i>';
    add('m-composer', 120, 244, 230, 16).innerHTML = '<i></i>';
    add('m-right', 380, 34, 100, 236);
    add('m-usage', 386, 39, 88, 3).innerHTML = '<span>Sitzung</span><i></i>';
    add('m-usage', 386, 45, 88, 3).innerHTML = '<span>Woche</span><i></i>';
    add('m-h', 386, 56, 40, 6, 'Skills');
    add('m-filter', 386, 65, 88, 9, 'Filtern …');
    for (let i = 0; i < 13; i++) {
      add('m-ln w', 388, 82 + i * 14, [48, 56, 40, 60, 44, 52, 38, 58, 46, 50, 42, 54, 40][i], 2.5);
      add('m-ln', 388, 87 + i * 14, [80, 74, 82, 70, 78, 76, 80, 72, 84, 70, 78, 80, 74][i], 2);
    }
  }

  function actorEl(a) {
    let e;
    if (a.k === 'fig') {
      e = pix(a.id, a.st);
      e.classList.add('h-fig');
      at(e, a.x, a.y, a.s, a.s);
    } else if (a.k === 'cur') {
      e = h('div', 'h-cur');
      e.innerHTML = '<svg viewBox="0 0 12 16" width="9" height="12"><path d="M1 1v12l3.2-3 2.3 5 2-.9-2.2-5H11z"/></svg>';
      at(e, a.x, a.y);
    } else {
      e = h('div', 'h-box ' + a.cls, a.text);
      at(e, a.x, a.y, a.w, a.h);
      // Schild mit Figur (Agenten-Leiste) oder neue, eigene Figur
      if (a.cls.startsWith('chip')) {
        const isNew = a.cls.includes('new');
        const figId = isNew ? 'mein-agent' : chipIdFrom(a);
        const st = a.cls.includes('wait') ? 'wait' : isNew ? 'idle' : 'work';
        const label = CHIPS.find((c) => c[0] === figId)?.[1] || 'Neu';
        e.append(pix(figId, st, 'green'), h('span', 'm-chip-name', label));
        if (a.cls.includes('x2')) e.append(h('span', 'h-x2', '×2'));
      }
    }
    e.classList.add('h-a');
    if (a.a) e.classList.add('a-' + a.a);
    if (a.f) { e.style.setProperty('--fx', `${a.f[0]}px`); e.style.setProperty('--fy', `${a.f[1]}px`); }
    return e;
  }
  // Das Schild verrät seinen Agenten über die x-Position.
  function chipIdFrom(a) { return CHIPS.find((c) => c[2] === a.x)?.[0] || 'claude'; }

  // Kameraeinstellung: Ausschnitt `f` füllt das Feld.
  function camera(f) {
    if (!f) return 'translate(0px, 0px) scale(1)';
    const z = Math.min(3.2, Math.min(480 / f.w, 270 / f.h) * 0.92);
    const cx = f.x + f.w / 2;
    const cy = f.y + f.h / 2;
    let tx = 240 - cx * z;
    let ty = 135 - cy * z;
    tx = Math.min(0, Math.max(480 - 480 * z, tx));
    ty = Math.min(0, Math.max(270 - 270 * z, ty));
    return `translate(${tx.toFixed(1)}px, ${ty.toFixed(1)}px) scale(${z.toFixed(3)})`;
  }

  // ---------- Hilfe-Zentrale ----------
  let root = null;   // Overlay
  let els = {};      // wichtige Teile
  let current = null; // Thema-ID oder null = Überblick
  let playTimer = 0;
  let inerted = [];

  function setInert(on, except) {
    if (on) {
      inerted = [...document.body.children].filter((c) => !except.includes(c) && c.tagName !== 'SCRIPT' && !c.inert);
      inerted.forEach((c) => { c.inert = true; });
    } else {
      inerted.forEach((c) => { c.inert = false; });
      inerted = [];
    }
  }

  function build() {
    root = h('div', 'hilfe-back');
    root.hidden = true;
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-label', 'Bertfinity-Hilfe');
    const panel = h('div', 'hilfe');
    // Navigation: Suche + Themen
    const nav = h('nav', 'hilfe-nav');
    const search = h('input', 'hilfe-search');
    search.type = 'search';
    search.placeholder = 'Was suchst du?';
    search.spellcheck = false;
    search.setAttribute('aria-label', 'Hilfe durchsuchen');
    const list = h('div', 'hilfe-list');
    nav.append(search, list);
    // Inhalt
    const main = h('section', 'hilfe-main');
    const close = h('button', 'hilfe-close', '✕');
    close.title = 'Schließen (Esc)';
    close.setAttribute('aria-label', 'Hilfe schließen');
    close.onclick = closeHelp;
    const body = h('div', 'hilfe-body');
    main.append(close, body);
    panel.append(nav, main);
    root.append(panel);
    root.addEventListener('mousedown', (e) => { if (e.target === root) closeHelp(); });
    document.body.append(root);
    els = { panel, search, list, body };

    search.addEventListener('input', renderList);
    search.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { const first = list.querySelector('.hilfe-item'); if (first) first.click(); }
      if (e.key === 'ArrowDown') { e.preventDefault(); list.querySelector('.hilfe-item')?.focus(); }
    });
    list.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      const items = [...list.querySelectorAll('.hilfe-item')];
      const i = items.indexOf(document.activeElement);
      e.preventDefault();
      if (e.key === 'ArrowUp' && i <= 0) { search.focus(); return; }
      items[Math.max(0, Math.min(items.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))]?.focus();
    });
  }

  const norm = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  function matches(t, q) {
    if (!q) return true;
    const hay = norm([t.t, t.s, t.k, ...(t.steps || []), ...(t.keys || []).flat()].join(' '));
    return norm(q).split(/\s+/).filter(Boolean).every((w) => hay.includes(w));
  }

  function renderList() {
    const q = els.search.value.trim();
    const list = els.list;
    list.innerHTML = '';
    if (!q) {
      const home = h('button', 'hilfe-item home' + (current === null ? ' on' : ''), 'Überblick');
      home.onclick = () => showTopic(null);
      list.append(home);
    }
    let hits = 0;
    for (const [g, label] of GROUPS) {
      const items = T.filter((t) => t.g === g && matches(t, q));
      if (!items.length) continue;
      list.append(h('div', 'hilfe-group', label));
      for (const t of items) {
        hits++;
        const b = h('button', 'hilfe-item' + (t.id === current ? ' on' : ''), t.t);
        b.onclick = () => showTopic(t.id);
        list.append(b);
      }
    }
    if (!hits) {
      const empty = h('p', 'hilfe-empty');
      empty.append(`Nichts gefunden zu „${q}“. Versuch ein anderes Wort, zum Beispiel `);
      for (const [i, w] of ['Kunde', 'Postfach', 'Schriften'].entries()) {
        const b = h('button', 'hilfe-suggest', w);
        b.onclick = () => { els.search.value = w; renderList(); els.search.focus(); };
        empty.append(b, i < 2 ? (i === 1 ? ' oder ' : ', ') : '.');
      }
      list.append(empty);
    }
  }

  function stage(topic) {
    const st = h('div', 'h-stage');
    const wrap = h('div', 'h-wrap');
    const mini = h('div', 'h-mini');
    drawMini(mini);
    wrap.append(mini);
    st.append(wrap);
    // Pixel-Übergang: eine Kachelschicht, deren Kacheln in zufälliger Reihenfolge verschwinden.
    if (!reduce.matches) {
      const px = h('div', 'h-pixels');
      for (let i = 0; i < 144; i++) { const k = h('i'); k.style.setProperty('--d', `${Math.round(Math.random() * 420)}ms`); px.append(k); }
      st.append(px);
      setTimeout(() => px.remove(), 600);
    }
    const fit = () => { const k = st.clientWidth / 480; if (k) wrap.style.transform = `scale(${k})`; };
    new ResizeObserver(fit).observe(st);
    requestAnimationFrame(fit);
    return { st, mini };
  }

  function showTopic(id) {
    clearTimeout(playTimer);
    current = id;
    renderList();
    const body = els.body;
    body.innerHTML = '';
    body.scrollTop = 0;
    if (id === null) return renderHome(body);
    const t = byId[id];
    if (t.bild) {
      const st = h('div', 'h-stage h-bild');
      const img = h('img');
      img.src = t.bild.src;
      img.alt = t.bild.alt;
      st.append(img);
      body.append(st);
    } else {
      showScene(t, body);
    }
    showText(t, body);
  }

  function showScene(t, body) {
    const { st, mini } = stage(t);
    // Bereich hervorheben, dann Kamera hinfahren, dann spielen die Darsteller.
    for (const key of t.map || []) { const r = R[key]; mini.append(at(h('div', 'm-lit'), r.x - 1.5, r.y - 1.5, r.w + 3, r.h + 3)); }
    const actors = h('div', 'h-actors');
    for (const a of t.scene()) actors.append(actorEl(a));
    mini.append(actors);
    mini.style.transform = camera(null);
    body.append(st);
    const still = reduce.matches;
    if (still) {
      mini.style.transform = camera(t.focus);
      actors.classList.add('play');
    } else {
      mini.getBoundingClientRect(); // Startbild festhalten, dann fahren
      setTimeout(() => { mini.style.transform = camera(t.focus); }, 40);
      playTimer = setTimeout(() => actors.classList.add('play'), 1050);
    }
  }

  function showText(t, body) {
    const text = h('div', 'hilfe-text');
    const title = h('h2', 'hilfe-title', t.t);
    title.id = 'hilfeTitel';
    text.append(title, h('p', 'hilfe-sum', t.s));
    if (t.steps.length) {
      const ol = h('ol', 'hilfe-steps');
      for (const s of t.steps) ol.append(withKeys(h('li'), s));
      text.append(ol);
    }
    if (t.keys) {
      const dl = h('dl', 'hilfe-keys');
      for (const [k, d] of t.keys) {
        const dt = h('dt');
        for (const part of k.split(' ')) dt.append(['/', '…', 'oder'].includes(part) ? h('span', 'sep', part) : h('kbd', '', part));
        dl.append(dt, h('dd', '', d));
      }
      text.append(dl);
    }
    const actions = h('div', 'hilfe-actions');
    if (t.show.length) {
      const show = h('button', 'hilfe-show', 'Zeig’s mir in der App');
      show.onclick = () => { closeHelp(true); startTour(t.show, { back: t.id }); };
      actions.append(show);
    } else if (t.id === 'updates' || t.id === 'rueckfragen' || t.id === 'lightroom' || t.id === 'blender' || t.id === 'schnittstelle') {
      actions.append(h('span', 'hilfe-note', 'Das steht im Menü „Bertfinity“ ganz oben links.'));
    }
    const i = T.indexOf(t);
    const next = T[i + 1];
    if (next) {
      const nb = h('button', 'hilfe-next', `Weiter: ${next.t}`);
      nb.onclick = () => showTopic(next.id);
      actions.append(nb);
    }
    text.append(actions);
    body.append(text);
    root.setAttribute('aria-labelledby', 'hilfeTitel');
  }

  // Tastenzeichen in Texten als kleine Tasten setzen.
  function withKeys(node, s) {
    const parts = s.split(/(⌘[0-9A-Z?]|Enter|Pfeil rechts|(?<=oder )Tab\b)/);
    for (const p of parts) {
      if (/^(⌘[0-9A-Z?]|Enter|Tab|Pfeil rechts)$/.test(p)) node.append(h('kbd', '', p === 'Pfeil rechts' ? '→' : p));
      else if (p) node.append(p);
    }
    return node;
  }

  function renderHome(body) {
    const { st, mini } = stage(null);
    st.classList.add('map');
    const cap = h('p', 'hilfe-cap', 'Fahr mit der Maus über die Karte und klick auf eine Stelle.');
    const spots = [
      ['agents', 'agenten'], ['manage', 'verwalten'], ['wissen', 'wissen'], ['order', 'auftrag'], ['council', 'rat'],
      ['help', 'tipps'], ['drop', 'projekt'], ['recent', 'projekt'], ['kunde', 'kunden'], ['tree', 'dateien'], ['memory', 'memory'],
      ['tabs', 'projekt'], ['toggles', 'eingabe'], ['term', 'claude'], ['composer', 'eingabe'], ['usage', 'limit'], ['skills', 'skills'],
    ];
    for (const [r, id] of spots) {
      const b = at(h('button', 'm-spot'), R[r].x, R[r].y, R[r].w, R[r].h);
      b.setAttribute('aria-label', byId[id].t);
      const say = () => { cap.textContent = `${byId[id].t}: ${byId[id].s}`; cap.classList.add('on'); };
      b.onmouseenter = say;
      b.onfocus = say;
      b.onmouseleave = () => { cap.textContent = 'Fahr mit der Maus über die Karte und klick auf eine Stelle.'; cap.classList.remove('on'); };
      b.onclick = () => showTopic(id);
      mini.append(b);
    }
    const intro = h('div', 'hilfe-text');
    const title = h('h2', 'hilfe-title', 'So ist Bertfinity aufgebaut');
    title.id = 'hilfeTitel';
    intro.append(title, h('p', 'hilfe-sum', 'Oben dein Team, links dein Projekt, in der Mitte das Gespräch mit Claude, rechts die Skills. Klick auf eine Stelle der Karte oder such dir links ein Thema aus.'));
    const actions = h('div', 'hilfe-actions');
    const tour = h('button', 'hilfe-show', 'Rundgang starten');
    tour.onclick = () => { closeHelp(true); startTour(TOUR); };
    actions.append(tour, h('span', 'hilfe-note', `${TOUR.filter((st) => visibleRect(st.sel)).length} Stationen, etwa drei Minuten.`));
    intro.append(actions);
    body.append(st, cap, intro);
  }

  function openHelp(id) {
    if (tourState) endTour(true);
    if (!root) build();
    if (typeof closePopover === 'function') closePopover();
    offerEl?.remove();
    const wasOpen = !root.hidden;
    root.hidden = false;
    if (!wasOpen) setInert(true, [root]);
    els.search.value = '';
    showTopic(id && byId[id] ? id : (wasOpen ? current : current ?? null));
    setTimeout(() => els.search.focus(), 0);
  }

  // keepFocus: nicht ins Terminal springen (z. B. weil gleich der Rundgang startet).
  function closeHelp(keepFocus) {
    if (!root || root.hidden) return;
    clearTimeout(playTimer);
    root.hidden = true;
    els.body.innerHTML = ''; // Szenen laufen nur, solange sie sichtbar sind
    setInert(false);
    if (keepFocus !== true && typeof focusTerminal === 'function') focusTerminal();
  }

  // ---------- Rundgang / „Zeig's mir“ ----------
  let tourState = null;

  function visibleRect(sel) {
    let box = null;
    for (const e of document.querySelectorAll(sel)) {
      if (e.closest('.hilfe-tour, .hilfe-back')) continue;
      if (e.checkVisibility && !e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue;
      const r = e.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) continue;
      box = box ? { l: Math.min(box.l, r.left), t: Math.min(box.t, r.top), r: Math.max(box.r, r.right), b: Math.max(box.b, r.bottom) }
        : { l: r.left, t: r.top, r: r.right, b: r.bottom };
    }
    return box;
  }

  function startTour(steps, opts = {}) {
    if (tourState) endTour(true);
    offerEl?.remove(); offerEl = null; // Angebot „Neu in Bertfinity?“ ist damit erledigt
    if (typeof closePopover === 'function') closePopover();
    // Für den allgemeinen Rundgang Stationen überspringen, die gerade nicht da sind.
    const list = opts.back ? steps : steps.filter((s) => visibleRect(s.sel));
    if (!list.length) return;
    const layer = h('div', 'hilfe-tour');
    const spot = h('div', 'tour-spot');
    const bubble = h('div', 'tour-bubble');
    bubble.setAttribute('role', 'dialog');
    bubble.setAttribute('aria-live', 'polite');
    layer.append(spot, bubble);
    layer.addEventListener('mousedown', (e) => { if (e.target === layer || e.target === spot) e.preventDefault(); });
    document.body.append(layer);
    setInert(true, [layer]);
    tourState = { list, i: 0, layer, spot, bubble, back: opts.back };
    const ro = new ResizeObserver(() => place());
    ro.observe(document.documentElement);
    tourState.ro = ro;
    spot.style.transition = 'none'; // erster Spot erscheint an Ort und Stelle
    renderStep();
    spot.getBoundingClientRect();
    spot.style.transition = '';
    setTimeout(() => layer.classList.add('on'), 20);
  }

  function renderStep() {
    const s = tourState;
    const step = s.list[s.i];
    const b = s.bubble;
    b.innerHTML = '';
    const head = h('div', 'tb-head');
    const img = pix('claude', s.i === s.list.length - 1 ? 'work' : 'idle');
    img.classList.add('tb-fig');
    const titles = h('div', 'tb-titles');
    titles.append(h('div', 'tb-title', step.title));
    if (s.list.length > 1) {
      const dots = h('div', 'tb-dots');
      dots.setAttribute('aria-label', `Schritt ${s.i + 1} von ${s.list.length}`);
      s.list.forEach((_, i) => dots.append(h('i', i === s.i ? 'on' : i < s.i ? 'done' : '')));
      titles.append(dots);
    }
    head.append(img, titles);
    const rect = visibleRect(step.sel);
    const p = withKeys(h('p', 'tb-text'), rect ? step.text : (step.missing || `${step.text} Gerade ist diese Stelle nicht zu sehen.`));
    const actions = h('div', 'tb-actions');
    const stop = h('button', 'tb-stop', s.back ? 'Zur Hilfe' : 'Beenden');
    stop.onclick = () => endTour();
    actions.append(stop, h('span', 'spacer'));
    if (s.i > 0) {
      const prev = h('button', 'tb-prev', 'Zurück');
      prev.onclick = () => go(-1);
      actions.append(prev);
    }
    const last = s.i === s.list.length - 1;
    const next = h('button', 'tb-next', last ? (s.back ? 'Fertig' : 'Los geht’s') : 'Weiter');
    next.onclick = () => (last ? endTour(!s.back) : go(1));
    actions.append(next);
    b.append(head, p, actions);
    s.hasTarget = !!rect;
    place();
    next.focus({ preventScroll: true });
  }

  function go(d) {
    const s = tourState;
    s.i = Math.max(0, Math.min(s.list.length - 1, s.i + d));
    renderStep();
  }

  function place() {
    const s = tourState;
    if (!s) return;
    const rect = visibleRect(s.list[s.i].sel);
    const W = innerWidth;
    const H = innerHeight;
    const b = s.bubble;
    const bw = b.offsetWidth;
    const bh = b.offsetHeight;
    s.layer.classList.toggle('nospot', !rect);
    if (!rect) {
      Object.assign(b.style, { left: `${(W - bw) / 2}px`, top: `${(H - bh) / 2}px` });
      return;
    }
    const pad = 6;
    const r = { l: Math.max(4, rect.l - pad), t: Math.max(4, rect.t - pad), r: Math.min(W - 4, rect.r + pad), b: Math.min(H - 4, rect.b + pad) };
    Object.assign(s.spot.style, { left: `${r.l}px`, top: `${r.t}px`, width: `${r.r - r.l}px`, height: `${r.b - r.t}px` });
    const gap = 14;
    const cx = (r.l + r.r) / 2;
    const cy = (r.t + r.b) / 2;
    let x;
    let y;
    let side;
    if (H - r.b >= bh + gap + 8) { side = 'below'; y = r.b + gap; x = cx - bw / 2; }
    else if (r.t >= bh + gap + 8) { side = 'above'; y = r.t - gap - bh; x = cx - bw / 2; }
    else if (W - r.r >= bw + gap + 8) { side = 'right'; x = r.r + gap; y = cy - bh / 2; }
    else if (r.l >= bw + gap + 8) { side = 'left'; x = r.l - gap - bw; y = cy - bh / 2; }
    else { side = 'over'; x = cx - bw / 2; y = H - bh - 16; }
    x = Math.max(12, Math.min(W - bw - 12, x));
    y = Math.max(12, Math.min(H - bh - 12, y));
    b.dataset.side = side;
    // Pfeil zeigt auf die Mitte des Elements.
    b.style.setProperty('--ax', `${Math.max(18, Math.min(bw - 18, cx - x))}px`);
    b.style.setProperty('--ay', `${Math.max(18, Math.min(bh - 18, cy - y))}px`);
    Object.assign(b.style, { left: `${x}px`, top: `${y}px` });
  }

  // quiet: ohne zurück zur Hilfe (z. B. am Ende des Einsteiger-Rundgangs).
  function endTour(quiet) {
    const s = tourState;
    if (!s) return;
    tourState = null;
    s.ro.disconnect();
    setInert(false);
    s.layer.remove();
    if (s.back && quiet !== true) openHelp(s.back);
    else if (typeof focusTerminal === 'function') focusTerminal();
  }

  addEventListener('resize', () => place());

  // ---------- Tasten ----------
  window.addEventListener('keydown', (e) => {
    // ⌘? auch ohne Menü (macOS fängt ⇧⌘/ manchmal fürs Hilfemenü ab).
    if (e.metaKey && e.key === '?' && !tourState) { e.preventDefault(); openHelp(); return; }
    if (tourState) {
      if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); endTour(); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); if (tourState.i < tourState.list.length - 1) go(1); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); go(-1); }
      return;
    }
    if (root && !root.hidden && e.key === 'Escape') {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (els.search.value && document.activeElement === els.search) { els.search.value = ''; renderList(); } else closeHelp();
    }
  }, true);

  // ---------- Erster Start: einmal dezent anbieten ----------
  const OFFER_KEY = 'bf-hilfe-angeboten';
  let offerEl = null;
  function offer() {
    if (localStorage.getItem(OFFER_KEY)) return;
    if (document.querySelector('.modal-back:not([hidden])')) { setTimeout(offer, 2000); return; } // nicht über einen offenen Dialog legen
    localStorage.setItem(OFFER_KEY, '1');
    if (tourState || (root && !root.hidden)) return;
    offerEl = h('div', 'hilfe-offer');
    offerEl.setAttribute('role', 'status');
    const img = pix('claude');
    img.classList.add('tb-fig');
    const txt = h('div', 'ho-text');
    txt.append(h('strong', '', 'Neu in Bertfinity?'), h('span', '', 'Ich zeig dir in zwei Minuten, wo alles ist. Die Hilfe findest du jederzeit hier oben.'));
    const later = h('button', 'tb-stop', 'Später');
    later.onclick = () => { offerEl.remove(); offerEl = null; };
    const go = h('button', 'tb-next', 'Rundgang starten');
    go.onclick = () => { offerEl.remove(); offerEl = null; startTour(TOUR); };
    const actions = h('div', 'tb-actions');
    actions.append(h('span', 'spacer'), later, go);
    txt.append(actions);
    offerEl.append(img, txt);
    document.body.append(offerEl);
  }

  // ---------- Anschlüsse ----------
  const btn = document.getElementById('helpBtn');
  if (btn) btn.onclick = (e) => { e.stopPropagation(); if (root && !root.hidden) closeHelp(); else openHelp(); };
  if (window.bf?.onMenu) {
    bf.onMenu((cmd) => {
      if (cmd === 'help') { if (root && !root.hidden) closeHelp(); else openHelp(); }
      if (cmd === 'tour') { closeHelp(true); startTour(TOUR); }
    });
  }
  setTimeout(offer, 2500);

  window.hilfe = { open: openHelp, close: closeHelp, tour: () => startTour(TOUR), show: (id) => byId[id] && startTour(byId[id].show, { back: id }) };
})();
