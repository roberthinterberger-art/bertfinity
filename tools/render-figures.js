// Backt die 3D-Knetfiguren einmal zu kleinen Animationen (animiertes WebP), die die App
// nur noch abspielt – so rechnet Bertfinity im Betrieb keine 3D-Grafik.
// Ausgabe: src/renderer/figures/<figur>-<zustand>.webp und <figur>-still.webp (Standbild).
// Eigene Agenten gibt es in jeder Farbe der Palette aus styles.css (--c-<name>).
// Aufruf: npm run figures   (braucht img2webp aus Homebrew: brew install webp)
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const root = path.join(__dirname, '..');
const out = path.join(root, 'src', 'renderer', 'figures');
const PX = 104;                                   // 52 CSS-Pixel × 2 (Retina)
const LOOP_MS = Math.PI * 2 * 1000;
// Bilder je Durchgang (6,28 s): ruhig 12 fps reicht, beim Arbeiten flüssiger.
const STATES = { idle: 75, work: 150, wait: 75 };
const KINDS = ['claude', 'design', 'code', 'seo', 'redaktion', 'research', 'qa', 'dynamic', 'video']; // neue hinten anhängen, sonst ändern sich die Phasen der anderen
const css = fs.readFileSync(path.join(root, 'src', 'renderer', 'styles.css'), 'utf8');
const palette = [...css.matchAll(/--c-([a-z]+):\s*(#[0-9a-f]{6})/gi)].map((m) => [m[1], m[2]]);
const img2webp = ['/opt/homebrew/bin/img2webp', '/usr/local/bin/img2webp'].find((p) => fs.existsSync(p));

app.dock?.hide();
app.whenReady().then(async () => {
  if (!img2webp) { console.error('img2webp fehlt: brew install webp'); app.exit(1); return; }
  const win = new BrowserWindow({ show: false, width: 200, height: 200 });
  await win.loadFile(path.join(__dirname, 'figures', 'bake.html'));
  while (!(await win.webContents.executeJavaScript('!!window.bakeReady'))) await new Promise((r) => setTimeout(r, 50));
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(out, { recursive: true });
  const jobs = [
    ...KINDS.map((k, i) => ({ name: k, kind: k, color: null, phase: i * 1.3 })),
    { name: 'custom', kind: 'custom', color: null, phase: 0.7 },
    ...palette.map(([c, hex], i) => ({ name: `custom-${c}`, kind: 'custom', color: hex, phase: 0.7 + i * 0.9 })),
  ];
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bf-figuren-'));
  for (const j of jobs) {
    for (const [st, n] of Object.entries(STATES)) {
      const urls = await win.webContents.executeJavaScript(
        `bake(${JSON.stringify(j.kind)}, ${JSON.stringify(j.color)}, ${JSON.stringify(st)}, ${n}, ${PX}, ${j.phase})`);
      const files = urls.map((u, i) => {
        const f = path.join(tmp, `${String(i).padStart(3, '0')}.png`);
        fs.writeFileSync(f, Buffer.from(u.split(',')[1], 'base64'));
        return f;
      });
      const d = String(Math.round(LOOP_MS / n));
      execFileSync(img2webp, ['-loop', '0', '-lossy', '-q', '82', '-m', '6', '-d', d, ...files, '-o', path.join(out, `${j.name}-${st}.webp`)], { stdio: 'ignore' });
      if (st === 'idle') execFileSync(img2webp, ['-lossy', '-q', '82', '-m', '6', files[0], '-o', path.join(out, `${j.name}-still.webp`)], { stdio: 'ignore' });
      for (const f of files) fs.rmSync(f);
    }
    console.log('fertig:', j.name);
  }
  fs.rmSync(tmp, { recursive: true, force: true });
  app.quit();
});
