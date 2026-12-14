// Bertfinity – Fortschritts-Streifen über dem Terminal für den laufenden Auftrag (Skill auftrag).
// emit.mjs meldet beim Schreiben einer Auftragsmappe nur ihren Dateinamen (ev.mappe). Dann liest
// diese Datei die Mappe über bf.wissen.read und zeigt den Plan als Segmente:
//   [x] erledigt · [~] läuft (Agentenfarbe) · [!] gescheitert (rot) · [?] wartet auf dich (orange)
//   [ ] offen: gestrichelt, wenn etwas aus „(braucht 1, 2)“ noch offen ist, sonst bereit.
// Je Tab eine Mappe (die zuletzt geschriebene). Bei Stop und SubagentStop neu lesen.
// Nur Text (textContent), Mappen können ungeprüften Inhalt enthalten.
// Nutzt aus renderer.js: tabs, active; aus wissen.js: openJob.
(() => {
  const TINT = { claude: '#ffb347', projektleiter: '#ffb347', design: '#c792ea', code: '#6aa6ff', seo: '#3ddc84', redaktion: '#ff7eb6', research: '#5fd7d7', qa: '#ff6b6b', video: '#7b7fe8' };
  const ZEICHEN = { x: 'erledigt', X: 'erledigt', '~': 'laeuft', '!': 'fehler', '?': 'dich', ' ': 'offen' };
  const ENDE = /^(fertig|abgebrochen)/i;
  const box = document.getElementById('fortschritt');
  if (!box) return;
  const seg = document.getElementById('fsSegmente');
  const text = document.getElementById('fsText');

  // Mappe lesen: { titel, status, schritte: [{ nr, zeichen, agent, text, braucht:[nr] }] }
  function lies(md) {
    const titel = (md.match(/^#\s+(.+)$/m)?.[1] || '').replace(/^Auftrag:\s*/i, '').trim().slice(0, 80);
    const status = (md.match(/^\*{0,2}Status:\*{0,2}\s*(.+)$/im)?.[1] || '').replace(/\*+/g, '').trim();
    const plan = md.split(/^##\s+Plan\s*$/m)[1]?.split(/^##\s/m)[0] || '';
    const schritte = [];
    for (const zeile of plan.split('\n')) {
      const m = zeile.match(/^\s*(\d{1,3})\.\s*\[([ xX~!?])\]\s*(.*)$/);
      if (!m || schritte.length >= 40) continue;
      let rest = m[3].trim();
      const b = rest.match(/\(braucht\s+([\d,\s]+(?:und\s+\d+)?)\)\s*$/i);
      const braucht = b ? (b[1].match(/\d+/g) || []).map(Number) : [];
      if (b) rest = rest.slice(0, b.index).trim();
      // Agent nur, wenn der Teil vor dem Doppelpunkt ein bekannter Agent, „Haltepunkt“ oder mein-team: ist
      // (sonst würde aus „Logo: drei Entwürfe“ der Agent „Logo“).
      let a = rest.match(/^\**([^:*]{1,30})\**:\s*/);
      if (a && !(TINT[agentKey(a[1])] || /^haltepunkt$/i.test(a[1].trim()) || /^(mein-team|bertfinity)$/i.test(a[1].trim()))) a = null;
      if (!a) { const m2 = rest.match(/^\**(mein-team:[\w-]{1,30})\**:\s*/); if (m2) a = m2; }
      const agent = a ? a[1].trim() : '';
      schritte.push({ nr: Number(m[1]), zeichen: ZEICHEN[m[2]], agent, text: (a ? rest.slice(a[0].length) : rest).replace(/\*\*/g, '').slice(0, 120), braucht });
    }
    return { titel, status, schritte };
  }

  const agentKey = (a) => {
    const k = a.toLowerCase().replace(/^bertfinity:|^mein-team:/, '').split(/[\s(/-]/)[0];
    return k === 'haltepunkt' ? '' : k;
  };

  async function lade(tab) {
    if (!tab?.mappe) return;
    const name = tab.mappe;
    const nr = (tab.fsNr = (tab.fsNr || 0) + 1); // nur die jüngste Antwort zählt
    let r;
    try { r = await bf.wissen.read('auftrag', name); } catch { return; }
    if (tab.mappe !== name || tab.fsNr !== nr || !r?.text) return;
    const neu = lies(r.text);
    // Schon fertig, als der Tab sie zum ersten Mal sah? Dann nicht aufdrängen.
    if (!tab.fortschritt && ENDE.test(neu.status)) return;
    tab.fortschritt = { ...neu, name };
    if (tab === active) render();
  }

  function render() {
    const f = active?.fortschritt;
    const zeigen = !!f && f.schritte.length > 0 && active.fortschrittZu !== f.name;
    box.hidden = !zeigen;
    if (!zeigen) return;
    const fertig = new Set(f.schritte.filter((s) => s.zeichen === 'erledigt').map((s) => s.nr));
    seg.replaceChildren();
    let laeuft = null; let dich = null; let fehler = null;
    for (const s of f.schritte) {
      let k = s.zeichen;
      if (k === 'offen') k = s.braucht.every((n) => fertig.has(n)) ? 'bereit' : 'wartet';
      const i = document.createElement('i');
      i.className = k;
      const ak = agentKey(s.agent);
      if (k === 'laeuft') {
        i.style.setProperty('--seg', TINT[ak] || 'var(--accent)');
        if (ak === 'qa') i.classList.add('qa');
        laeuft ||= s;
      }
      if (k === 'dich') {
        // Wartet erst wirklich auf dich, wenn alles davor erledigt ist.
        if (s.braucht.every((n) => fertig.has(n))) { i.classList.add('jetzt'); dich ||= s; }
      }
      if (k === 'fehler') fehler ||= s;
      i.title = `${s.nr}. ${s.agent ? `${s.agent}: ` : ''}${s.text}`;
      seg.append(i);
    }
    const n = f.schritte.length;
    const z = `${fertig.size}/${n}`;
    const b = (t) => { const e = document.createElement('b'); e.textContent = t; return e; };
    const teile = [];
    if (ENDE.test(f.status)) teile.push(b(/^fertig/i.test(f.status) ? 'Fertig' : 'Abgebrochen'), ` · ${f.titel}`);
    else if (laeuft) teile.push(b(`${laeuft.agent || 'Claude'} arbeitet`), ` · ${z} · ${f.titel}`);
    else if (dich) teile.push(b('Wartet auf dich'), ` · ${dich.text || f.titel}`);
    else if (/wartet/i.test(f.status)) teile.push(b('Wartet auf OK'), ` · ${f.titel}`);
    else teile.push(b(z), ` erledigt · ${f.titel}`);
    if (fehler) teile.push(` · Schritt ${fehler.nr} gescheitert`);
    text.replaceChildren(...teile);
    box.title = f.status ? `Status: ${f.status}` : '';
  }

  document.getElementById('fsLeiste').onclick = () => {
    const f = active?.fortschritt;
    if (f && typeof openJob === 'function') openJob({ name: f.name, status: f.status }, { vomStreifen: true });
  };
  document.getElementById('fsZu').onclick = () => {
    if (active?.fortschritt) active.fortschrittZu = active.fortschritt.name;
    render();
  };

  bf.onHook((ev) => {
    const tab = tabs.get(ev.tab);
    if (!tab) return;
    if (ev.mappe && typeof ev.mappe === 'string') {
      if (tab.mappe !== ev.mappe) { tab.mappe = ev.mappe; tab.fortschritt = null; tab.fortschrittZu = null; }
      lade(tab);
    } else if (tab.mappe && /^(Stop|SubagentStop)$/.test(ev.event)) {
      lade(tab);
    }
  });

  window.renderFortschritt = render;
})();
