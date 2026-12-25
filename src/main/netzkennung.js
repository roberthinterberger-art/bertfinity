// Bertfinity – In welchem Netz ist dieser Mac? Für die Schnittstelle (schnittstelle.js): Sie bleibt nur in dem Netz
// offen, in dem sie geöffnet wurde. macOS führt je Verbindung eine Kennung aus Adresse und Hardware-Nummer des
// Routers (NetworkSignature). Zwei fremde Netze mit gleichen Adressen lassen sich so unterscheiden.
// Gemerkt wird nur ein Prüfwert. Leere Liste = nicht bestimmbar (kein Netz, Netz ohne Router).
const crypto = require('node:crypto');
const { execFile } = require('node:child_process');

const scutil = (befehle) => new Promise((resolve, reject) => {
  const k = execFile('/usr/sbin/scutil', [], { timeout: 5000 }, (err, out) => (err ? reject(err) : resolve(String(out))));
  k.stdin.on('error', () => {});
  k.stdin.end(`${befehle.join('\n')}\n`);
});

async function netzkennung() {
  try {
    const dienste = [...(await scutil(['list State:/Network/Service/[^/]+/IPv4'])).matchAll(/= (State:\/Network\/Service\/[A-Za-z0-9-]+\/IPv4)/g)].map((m) => m[1]);
    const out = new Set();
    for (const d of dienste) {
      const t = await scutil([`show ${d}`]);
      if (/InterfaceName : (?:utun|ipsec|ppp)/.test(t)) continue; // VPN: kein eigenes Netz im Büro
      const kennung = t.match(/^\s*NetworkSignature : (\S.*RouterHardwareAddress=\S+)$/m)?.[1];
      if (kennung) out.add(crypto.createHash('sha256').update(kennung).digest('hex').slice(0, 32));
      else if (/Router : /.test(t)) return []; // Verbindung ohne Kennung: lieber „weiß nicht“
    }
    return [...out].sort();
  } catch { return []; }
}

module.exports = { netzkennung };
