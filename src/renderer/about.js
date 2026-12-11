// Bertfinity – „Über Bertfinity“ (App-Menü): Figur, Version, wer es gemacht hat, womit, Knöpfe zu
// Hilfe, Rundgang, Updates und GitHub, dazu die Spendenwand (auch als seltener Hinweis beim Start, unten).
// Aufbau wie „Über Spozfinder“, Aussehen wie die App.
// Nutzt aus work.js: el, showModal, closeModal; aus avatars.js: avatarFor; aus hilfe.js: window.hilfe.
(() => {
  const ABOUT = {
    name: 'Bertfinity',
    author: 'Robert Hinterberger',
    year: '2026',
    tagline: 'Deine kleine Agentur rund um Claude Code',
    description: 'Eine Arbeitsumgebung für Claude Code auf dem Mac: mit Agenten-Team, Kunden und ihren Marken, '
      + 'Agentur-Wissen zum Teilen, Rat, Aufträgen, geplanten Aufgaben und Hilfe. Kostenlos und ohne Datensammlung.',
  };

  async function openAbout() {
    let info = {};
    try { info = await bf.appInfo(); } catch { /* ohne Angaben */ }
    const box = el('div', 'modal about');
    box.setAttribute('aria-labelledby', 'aboutTitel');

    // Claude mit Krone als Pixel-Figur (wie in der Hilfe), arbeitet vergnügt vor sich hin.
    const fig = el('div', 'about-fig px-work');
    fig.innerHTML = window.avatarFor ? window.avatarFor('claude') : '';
    fig.querySelector('img')?.remove();
    fig.style.setProperty('--av-tint', '#ffb347');

    const title = el('h2', 'about-name');
    title.id = 'aboutTitel';
    title.innerHTML = 'Bert<span>finity</span>';
    const version = el('div', 'about-version', info.version ? `Version ${info.version}` : '');
    version.title = 'Zum Kopieren markieren';
    box.append(fig, title, el('div', 'about-tagline', ABOUT.tagline), version, el('p', 'about-desc', ABOUT.description));

    const rows = el('dl', 'about-rows');
    const row = (k, v) => rows.append(el('dt', '', k), el('dd', '', v));
    row('Idee & Entwicklung', ABOUT.author);
    row('Umgesetzt mit', 'Electron · xterm.js · node-pty');
    row('Programmiert mit Unterstützung von', 'Claude Code');
    row('Systemvoraussetzung', 'macOS 13 oder neuer, Apple Silicon');
    if (info.macos) row('Läuft auf', `macOS ${info.macos}${info.electron ? ` · Electron ${info.electron}` : ''}`);
    box.append(rows);

    const actions = el('div', 'about-actions');
    const btn = (label, fn) => { const b = el('button', 'small', label); b.type = 'button'; b.onclick = fn; actions.append(b); return b; };
    btn('Hilfe öffnen', () => { closeModal(); window.hilfe?.open(); });
    btn('Rundgang starten', () => { closeModal(); window.hilfe?.tour(); });
    const upd = btn('Nach Updates suchen', async () => { await bf.checkUpdates(); closeModal(); });
    if (!info.packaged) { upd.disabled = true; upd.title = 'Geht nur in der installierten App.'; }
    btn('Auf GitHub ansehen', () => bf.openRepo());
    box.append(actions);

    // Spendenwand: Wer Danke sagen will, spendet für einen guten Zweck seiner Wahl und schreibt es auf GitHub.
    const spende = el('div', 'about-spende');
    spende.append(el('p', '', 'Bertfinity ist kostenlos. Wenn es dir hilft, spende gern für einen guten Zweck deiner Wahl, '
      + 'egal wofür und wie viel. Das Geld geht direkt dorthin, nicht an mich. Ich freue mich, wenn du auf der Spendenwand erzählst, wofür.'));
    const sw = el('button', 'small', '💚 Auf der Spendenwand eintragen');
    sw.type = 'button';
    sw.onclick = () => bf.openSpendenwand();
    spende.append(sw);
    box.append(spende);

    box.append(el('p', 'about-legal', `© ${ABOUT.year} ${ABOUT.author}. Kostenlos nutzbar, auch beruflich; nicht weiterverkaufen (PolyForm Shield 1.0.0, siehe LICENSE), ohne Gewähr. `
      + 'Claude und Claude Code sind Marken von Anthropic. Bertfinity ist ein unabhängiges Hobbyprojekt.'));

    const close = el('div', 'actions');
    const ok = el('button', 'primary', 'Schließen');
    ok.type = 'button';
    ok.onclick = closeModal;
    close.append(el('span', 'spacer'), ok);
    box.append(close);
    showModal(box);
    ok.focus();
  }

  window.openAbout = openAbout;
  bf.onMenu((cmd) => { if (cmd === 'about') openAbout(); });
  // Klick aufs Bertfinity-Logo oben links öffnet ebenfalls „Über Bertfinity“.
  const brand = document.getElementById('brand');
  if (brand) {
    brand.onclick = openAbout;
    brand.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openAbout(); } };
  }

  // ---------- Gelegentlicher Spenden-Hinweis ----------
  // Nur beim Start, erstmals 30 Tage nach dem ersten Start (bzw. nach dem Update, das diesen Hinweis brachte),
  // danach höchstens alle 90 Tage. „Nicht mehr fragen“ schaltet ihn für immer ab. Nie über einem offenen Fenster,
  // der Hilfe oder dem Rundgang: dann eben beim nächsten Start.
  const SP_KEY = 'bf.spenden';
  const TAG = 24 * 60 * 60 * 1000;
  const loadSp = () => { try { return JSON.parse(localStorage.getItem(SP_KEY)) || null; } catch { return null; } };
  const saveSp = (v) => { try { localStorage.setItem(SP_KEY, JSON.stringify(v)); } catch { /* egal */ } };

  function spendenHinweis() {
    const now = Date.now();
    const st = loadSp();
    if (!st) { saveSp({ erst: now, zuletzt: 0, aus: false }); return; }
    if (st.aus) return;
    const faellig = st.zuletzt ? st.zuletzt + 90 * TAG : st.erst + 30 * TAG;
    if (now < faellig) return;
    const modalOffen = document.querySelector('.modal-back:not([hidden])');
    const hilfeOffen = document.querySelector('.hilfe:not([hidden]), .hilfe-tour, .hilfe-offer');
    if (modalOffen || hilfeOffen) return;
    saveSp({ ...st, zuletzt: now });

    const box = el('div', 'hilfe-offer spenden-hinweis');
    box.setAttribute('role', 'status');
    const fig = el('span', 'tb-fig h-pix px-work');
    fig.innerHTML = window.avatarFor ? window.avatarFor('claude') : '';
    fig.querySelector('img')?.remove();
    fig.style.setProperty('--av-tint', '#ffb347');
    const txt = el('div', 'ho-text');
    txt.append(el('strong', '', 'Bertfinity bleibt kostenlos 💚'),
      el('span', '', 'Wenn es dir hilft: Spende für einen guten Zweck deiner Wahl und erzähl auf der Spendenwand, wofür. Das Geld geht direkt dorthin.'));
    const zu = () => box.remove();
    const nie = el('button', 'tb-stop', 'Nicht mehr fragen');
    nie.type = 'button';
    nie.onclick = () => { saveSp({ ...loadSp(), aus: true }); zu(); };
    const spaeter = el('button', 'tb-stop', 'Später');
    spaeter.type = 'button';
    spaeter.onclick = zu;
    const go = el('button', 'tb-next', 'Zur Spendenwand');
    go.type = 'button';
    go.onclick = () => { bf.openSpendenwand(); zu(); };
    const actions = el('div', 'tb-actions');
    actions.append(nie, el('span', 'spacer'), spaeter, go);
    txt.append(actions);
    box.append(fig, txt);
    document.body.append(box);
  }
  // Nach dem Hilfe-Angebot beim ersten Start (2,5 s), damit sich beide nie überlagern.
  setTimeout(spendenHinweis, 8000);
})();
