// Entfernt Debug-Einträge (mit Pfaden des Build-Rechners) aus node-pty, bevor signiert wird.
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

exports.default = async ({ appOutDir, packager }) => {
  const root = path.join(appOutDir, `${packager.appInfo.productFilename}.app`, 'Contents/Resources/app.asar.unpacked/node_modules/node-pty');
  for (const rel of fs.readdirSync(root, { recursive: true })) {
    const file = path.join(root, rel);
    if (!/(\.node|spawn-helper)$/.test(rel) || !fs.statSync(file).isFile()) continue;
    execFileSync('/usr/bin/strip', ['-S', '-x', file], { stdio: 'ignore' });
  }
};
