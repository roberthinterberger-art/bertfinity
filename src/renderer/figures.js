// Bertfinity – Figuren auf den Agenten-Schildern.
// Zwei Arten, umschaltbar in „Agenten verwalten“: 3D-Knetfiguren oder Pixel-Figuren.
// Beim ersten Start sind die Pixel-Figuren eingestellt; wer Bertfinity schon benutzt hat
// (gemerkte Tabs/Projekte) und nie umgeschaltet hat, behält die 3D-Figuren.
// Die 3D-Figuren sind fertig gebackene kleine Animationen (figures/*.webp, erzeugt mit
// npm run figures); hier wird nur je nach Zustand die passende Datei gezeigt:
// .active = arbeitet, .waiting = wartet, sonst ruhig. Ist Bertfinity nicht im Vordergrund,
// stehen ruhige Figuren still (Standbild) – arbeitende und wartende bewegen sich weiter.
(() => {
  const KEY = 'bf-figures';
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const mode = () => (localStorage.getItem(KEY) === 'pixel' ? 'pixel' : '3d');
  if (localStorage.getItem(KEY) === null) {
    const schonBenutzt = localStorage.getItem('bf.tabs') !== null || localStorage.getItem('bf.recent') !== null;
    localStorage.setItem(KEY, schonBenutzt ? '3d' : 'pixel');
  }

  function update() {
    const on = mode() === '3d';
    document.documentElement.classList.toggle('fig3d', on);
    const front = document.hasFocus();
    for (const img of document.querySelectorAll('img.av3d')) {
      const chip = img.closest('.agent');
      let st = chip?.classList.contains('waiting') ? 'wait' : chip?.classList.contains('active') ? 'work' : 'idle';
      if (!on || reduce.matches || (st === 'idle' && !front)) st = 'still';
      const src = `figures/${img.dataset.fig}-${st}.webp`;
      if (img.getAttribute('src') !== src) img.setAttribute('src', src);
    }
  }

  window.figureMode = mode;
  window.setFigureMode = (m) => { localStorage.setItem(KEY, m === 'pixel' ? 'pixel' : '3d'); update(); };

  // Fehlt eine Datei (sollte nicht vorkommen), bleibt die Pixel-Figur sichtbar.
  document.addEventListener('error', (e) => {
    if (e.target instanceof HTMLImageElement && e.target.classList.contains('av3d')) e.target.closest('.agent')?.classList.add('no3d');
  }, true);

  let queued = false;
  const soon = () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; update(); }); } };
  new MutationObserver(soon).observe(document.getElementById('agents'), { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
  addEventListener('focus', soon);
  addEventListener('blur', soon);
  reduce.addEventListener('change', soon);
  update();
})();
