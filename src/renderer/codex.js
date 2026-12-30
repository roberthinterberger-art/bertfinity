// Bertfinity – „Mit Codex weiter“ und „Zurück zu Claude“ (Knopf #codexBtn und Knopf im Limit-Hinweis),
// dazu Codex' Nutzungslimit unter den Balken von Claude. Hauptprozess: main/codex.js.
// tab.codex = { name, from, transcript, cwd }: Übergabe-Datei und das Claude-Gespräch, aus dem sie kam.
// tab.codexRunning: Codex läuft gerade im Terminal dieses Tabs (sonst ist wieder die Shell vorn).
const CODEX_GRUND = {
  fehlt: 'Codex ist auf diesem Mac noch nicht installiert.\n\nSo geht es: im Terminal „brew install --cask codex“ eingeben (oder die Anleitung auf developers.openai.com/codex nehmen) und danach hier noch einmal klicken. Du brauchst ein ChatGPT-Konto.',
  schreiben: 'Die Übergabe konnte nicht gespeichert werden. Ist der Datenordner von Bertfinity beschreibbar?',
  lesen: 'Bertfinity konnte das Gespräch mit Codex gerade nicht lesen. Bitte noch einmal versuchen. Claude sieht die geänderten Dateien auch so: Sag dort einfach, dass du mit Codex weitergearbeitet hast.',
  leer: 'Bertfinity findet zu diesem Tab noch keine Antwort von Codex. Hast du in Codex ein neues Gespräch begonnen, sag Claude einfach selbst, was du dort gemacht hast.',
};
let codexBusy = false;

function renderCodex() {
  const da = !!active?.codex;
  $('#codexLabel').textContent = da ? 'Zurück zu Claude' : 'Mit Codex weiter';
  $('#codexBtn').title = da
    ? 'Gibt Claude einen Bericht, was du mit Codex gemacht hast, und wechselt dorthin'
    : 'Claudes Limit erreicht? Codex (OpenAI) macht in einem neuen Tab an derselben Stelle weiter. Braucht Codex und ein ChatGPT-Konto.';
}

async function zuCodex(tab) {
  if (!tab || codexBusy) return;
  if (tab.game) { noticeBox('Bitte zuerst einen Tab mit deinem Projekt wählen.'); return; }
  if (tab.claudeState !== 'off' || tab.running.size) { noticeBox('Claude arbeitet gerade oder wartet auf eine Antwort von dir. Bitte danach noch einmal klicken, sonst ändern beide dieselben Dateien.'); return; }
  const start = async () => {
    codexBusy = true;
    try {
      const r = tab.resume || null; // Gespräch, in dem schon etwas steht
      const u = await bf.codex.uebergabe({ transcript: r?.transcript, project: tab.project, kunde: tab.kunde ?? tab.kundeAuto ?? null });
      if (!u?.ok) { noticeBox(CODEX_GRUND[u?.grund] || CODEX_GRUND.schreiben); return; }
      createTab(tab.project, null, { befehl: u.befehl, kunde: tab.kunde, info: { name: u.name, from: r?.id || null, transcript: r?.transcript || null, cwd: r?.cwd || null } });
      setTimeout(ladeCodexLimit, 15000);
    } catch { noticeBox(CODEX_GRUND.schreiben); } finally { codexBusy = false; }
  };
  // Einmal klar sagen, dass Daten zu einem anderen Anbieter gehen.
  if (localStorage.getItem('bf.codexOk') === '1') { start(); return; }
  confirmBox('Mit Codex weitermachen? Bertfinity gibt Codex den letzten Teil dieses Gesprächs, den Projektstand, das Agentur-Handbuch, die Liste deiner Agenten und die Marke des gewählten Kunden mit. Diese Daten und alle Dateien, die Codex öffnet (auch Kundenunterlagen und Notizen der Agenten), gehen an OpenAI. Bei Kundenprojekten bitte vorher überlegen, ob das in Ordnung ist. Diese Frage kommt nur beim ersten Mal.', 'Mit Codex weiter', () => {
    try { localStorage.setItem('bf.codexOk', '1'); } catch { /* egal */ }
    start();
  });
}

async function zuClaude(tab) {
  if (codexBusy) return;
  if (codexArbeitet(tab)) { noticeBox('Codex arbeitet gerade noch. Bitte danach noch einmal klicken, sonst ändern beide dieselben Dateien.'); return; }
  codexBusy = true;
  try {
    const c = tab.codex;
    const z = await bf.codex.zurueck(c.name);
    if (!z?.ok) { noticeBox(CODEX_GRUND[z?.grund] || CODEX_GRUND.lesen); return; }
    const frei = [...tabs.values()].filter((t) => !t.codex && !t.game);
    let ziel = c.from && frei.find((t) => t.sessionId === c.from || t.resume?.id === c.from);
    if (ziel) activateTab(ziel);
    else {
      const r = UUID.test(c.from || '') && typeof c.transcript === 'string' && (await bf.fs.existing([c.transcript])).length ? { id: c.from, cwd: c.cwd, transcript: c.transcript } : null;
      ziel = createTab(tab.project, r);
      // Der neue Tab bereitet sich erst vor (Kunde, Ordner): warten, bis er Claude selbst gestartet hat,
      // sonst startet ensureClaude() eine zweite Shell, und der Bericht geht verloren.
      for (const t0 = Date.now(); (tab.project || r) && !ziel.claudeLaunchedAt && !ziel.closed && Date.now() - t0 < 10000;) await sleep(50);
    }
    // Ein frisch gestartetes Gespräch braucht einen Moment, bis die Eingabezeile da ist.
    if (!await ensureClaude(ziel)) {
      if (!ziel.closed && !ziel.note) noticeBox('Claude ist nicht rechtzeitig gestartet und hat den Bericht noch nicht bekommen. Bitte im Codex-Tab noch einmal auf „Zurück zu Claude“ klicken.');
      return;
    }
    for (const t0 = Date.now(); !composer.find(ziel) && !ziel.closed && Date.now() - t0 < 15000;) await sleep(150);
    await sendToClaude(ziel, z.prompt);
  } catch { noticeBox(CODEX_GRUND.lesen); } finally { codexBusy = false; }
}

$('#codexBtn').onclick = () => { if (!active) return; if (active.codex) zuClaude(active); else zuCodex(active); };
$('#tabNoteCodex').onclick = () => zuCodex(active);

// Ist Codex beendet, gehört der Tab wieder der Shell (dann darf dort auch Claude starten).
setInterval(async () => {
  for (const tab of tabs.values()) {
    if (!tab.codexRunning || !tab.ptyId || tab.starting || Date.now() - tab.codexAt < 8000) continue;
    const pty = tab.ptyId;
    try { if (await bf.pty.atShell(pty) && tab.ptyId === pty) { tab.codexRunning = false; renderTabs(); } } catch { /* nächstes Mal */ }
  }
}, 3000);

// ---------- Nutzungslimit von Codex ----------
// Erst abfragen, wenn Codex in Bertfinity benutzt wurde; danach alle 3 Minuten, solange ein Codex-Tab läuft.
let codexLimit = null;
try { codexLimit = JSON.parse(localStorage.getItem('bf.codexLimit')); } catch { /* nichts gespeichert */ }
if (!Array.isArray(codexLimit)) codexLimit = null;

function renderCodexLimit() {
  const box = $('#usageCodex');
  box.hidden = !codexLimit?.length;
  if (box.hidden) return;
  const now = Date.now() / 1000;
  const zeilen = codexLimit.map((w) => {
    const row = document.createElement('div');
    row.className = 'usage-row';
    row.innerHTML = '<span class="usage-label"></span><span class="usage-bar"><i></i></span><span class="usage-reset"></span><span class="usage-pct"></span>';
    const kurz = w.mins && w.mins <= 1440;
    const name = !w.mins ? 'Limit' : kurz ? 'Sitzung' : w.mins <= 11000 ? 'Woche' : 'Monat';
    const zeitOk = Number.isFinite(w.resets_at) && w.resets_at > 0 && w.resets_at < 1e11;
    const vorbei = zeitOk && w.resets_at <= now;
    const pct = vorbei ? 0 : Math.max(0, Math.min(100, Math.round(w.used)));
    const d = new Date((w.resets_at || 0) * 1000);
    const zeit = d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
    const neu = !zeitOk || vorbei ? '' : kurz ? `neu ab ${zeit} Uhr` : `neu ab ${d.toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'numeric' })}, ${zeit}`;
    row.querySelector('.usage-label').textContent = name;
    row.querySelector('i').style.width = `${pct}%`;
    row.querySelector('.usage-pct').textContent = `${pct} %`;
    row.querySelector('.usage-reset').textContent = neu;
    row.classList.toggle('high', pct >= 90);
    row.classList.toggle('has-reset', !!neu);
    row.title = `Codex, ${name}\n${pct} % verwendet${neu ? `\n${neu}` : ''}`;
    return row;
  });
  $('#usageCodexRows').replaceChildren(...zeilen);
}

async function ladeCodexLimit() {
  let s = null;
  try { s = await bf.codex.status(); } catch { return; }
  if (s?.angemeldet === null || (s?.angemeldet && !s.limits.length)) return; // gerade nicht abrufbar: alten Stand lassen
  codexLimit = s?.limits?.length ? s.limits : null;
  try { if (codexLimit) localStorage.setItem('bf.codexLimit', JSON.stringify(codexLimit)); else localStorage.removeItem('bf.codexLimit'); } catch { /* egal */ }
  renderCodexLimit();
}
renderCodexLimit();
setInterval(renderCodexLimit, 60_000);
setInterval(() => { if ([...tabs.values()].some((t) => t.codexRunning)) ladeCodexLimit(); }, 180_000);
if (localStorage.getItem('bf.codexOk') === '1') setTimeout(ladeCodexLimit, 6000);
