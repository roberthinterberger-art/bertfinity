// Oranges Finder-Etikett an einen Ordner hängen (wenn es fehlt).
// Finder-Etiketten stehen im erweiterten Attribut _kMDItemUserTags als binäre
// Plist mit Einträgen „Name\nFarbnummer“; Orange ist Farbe 7. Vorhandene
// Etiketten bleiben erhalten.
const { execFile } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ATTR = 'com.apple.metadata:_kMDItemUserTags';
const ORANGE = 'Orange\n7';
const run = (cmd, args) => new Promise((res) =>
  execFile(cmd, args, { maxBuffer: 1 << 20 }, (err, out) => res(err ? null : out)));

async function readTags(dir) {
  const hex = await run('/usr/bin/xattr', ['-px', ATTR, dir]);
  if (!hex) return [];
  const tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bf-tag-')), 'tags.plist');
  try {
    fs.writeFileSync(tmp, Buffer.from(hex.replace(/\s+/g, ''), 'hex'));
    const json = await run('/usr/bin/plutil', ['-convert', 'json', '-o', '-', tmp]);
    const list = json ? JSON.parse(json) : null;
    if (!Array.isArray(list)) throw new Error('unlesbar');
    return list.filter((t) => typeof t === 'string');
  } finally { fs.rmSync(path.dirname(tmp), { recursive: true, force: true }); }
}

async function tagOrange(dir) {
  if (typeof dir !== 'string' || !path.isAbsolute(dir)) return false;
  try { if (!fs.statSync(dir).isDirectory()) return false; } catch { return false; }
  let tags;
  try { tags = await readTags(dir); } catch { return false; } // Lieber nichts tun als Etiketten zerstören.
  if (tags.some((t) => t.split('\n')[0] === 'Orange')) return true;
  tags.push(ORANGE);
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bf-tag-'));
  try {
    const src = path.join(tmpDir, 'tags.json');
    const bin = path.join(tmpDir, 'tags.plist');
    fs.writeFileSync(src, JSON.stringify(tags));
    if ((await run('/usr/bin/plutil', ['-convert', 'binary1', '-o', bin, src])) === null) return false;
    const hex = fs.readFileSync(bin).toString('hex');
    return (await run('/usr/bin/xattr', ['-wx', ATTR, hex, dir])) !== null;
  } finally { fs.rmSync(tmpDir, { recursive: true, force: true }); }
}

module.exports = { tagOrange };
