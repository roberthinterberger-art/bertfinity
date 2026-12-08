// Bertfinity – „Über Bertfinity“ (App-Menü): Figur, Version, wer es gemacht hat, womit, Knöpfe zu
// Hilfe, Rundgang, Updates und GitHub. Aufbau wie „Über Spozfinder“, Aussehen wie die App.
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

    box.append(el('p', 'about-legal', `© ${ABOUT.year} ${ABOUT.author}. Freie Software unter der MIT-Lizenz, ohne Gewähr. `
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
})();
