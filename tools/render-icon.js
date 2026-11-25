// Rendert build/icon.svg in PNGs und baut build/icon.icns (macOS).
// Aufruf: npx electron tools/render-icon.js
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

app.dock?.hide();
app.whenReady().then(async () => {
  const root = path.join(__dirname, '..');
  const svg = fs.readFileSync(path.join(root, 'build', 'icon.svg'), 'utf8');
  const win = new BrowserWindow({ show: false, webPreferences: { offscreen: true } });
  await win.loadURL('data:text/html,<html><body></body></html>');
  const sizes = [16, 32, 64, 128, 256, 512, 1024];
  const set = path.join(root, 'build', 'icon.iconset');
  fs.rmSync(set, { recursive: true, force: true });
  fs.mkdirSync(set);
  for (const s of sizes) {
    const dataUrl = await win.webContents.executeJavaScript(`new Promise((res) => {
      const img = new Image();
      img.onload = () => { const c = document.createElement('canvas'); c.width = c.height = ${s};
        const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(img, 0, 0, ${s}, ${s}); res(c.toDataURL('image/png')); };
      img.src = 'data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}';
    })`);
    const png = Buffer.from(dataUrl.split(',')[1], 'base64');
    if (s === 1024) fs.writeFileSync(path.join(root, 'build', 'icon.png'), png);
    if (s <= 512) fs.writeFileSync(path.join(set, `icon_${s}x${s}.png`), png);
    if (s >= 32) fs.writeFileSync(path.join(set, `icon_${s / 2}x${s / 2}@2x.png`), png);
  }
  execFileSync('/usr/bin/iconutil', ['-c', 'icns', set, '-o', path.join(root, 'build', 'icon.icns')]);
  fs.rmSync(set, { recursive: true, force: true });
  console.log('icon.png und icon.icns erstellt');
  app.quit();
});
