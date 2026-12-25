// Bertfinity – gemeinsame Auftragsliste und Vorschläge der Schnittstelle (siehe schnittstelle.js).
// Ablage: <Datenordner>/schnittstelle/auftraege/<id>.json und vorschlaege/<id>.json, eine Datei je Eintrag.
// Erledigtes (fertig, zurückgezogen, entschieden) wandert nach archiv/ und bleibt lesbar, bis der Nutzer aufräumt.
// Bewusst NICHT in agentur/auftraege: Diese Mappen liest der Hook, sie bleiben unberührt.
//
// Nur der Hauptprozess schreibt hier, alles läuft ohne Pause (synchron) hintereinander. Darum kann beim
// Übernehmen nur einer gewinnen. Geschrieben wird erst eine Hilfsdatei, dann umbenannt: Nach einem Absturz
// steht der alte oder der neue Stand da, nie ein halber. Wer etwas tut, sagt der Aufrufer (aus dem Schlüssel).
// Die Übersicht (ohne die langen Texte) steht im Speicher und wird einmal eingelesen, nicht bei jeder Abfrage.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { saeubern, einzeilig } = require('./material');

const AUFTRAG_RE = /^a-[0-9a-f]{8}$/;
const VORSCHLAG_RE = /^v-[0-9a-f]{8}$/;
const MAX = {
  titel: 120, text: 12_000, kunde: 80, meldung: 6_000, ablageort: 500, lehre: 600,
  meldungen: 50, meldungenZeichen: 60_000, // je Auftrag
  offen: 1000, archiv: 5000, jePerson: 50, // Einträge
  amTag: 60, vorschlaegeAmTag: 30, // je Person in 24 Stunden, auch Zurückgezogenes zählt
};
const TAG = 24 * 60 * 60_000;
const DOPPELT = 10 * 60_000; // gleicher Eintrag so kurz danach = Wiederholung nach verlorener Antwort
const STAND = { offen: 'offen', arbeit: 'in Arbeit', fertig: 'fertig', zurueck: 'zurückgezogen' };
const EINTRAGEN = 'wird eingetragen'; // Vorschlag: zwischen „übernehmen“ geklickt und wirklich eingetragen

// Meldungen, die der Aufrufer lesen soll (alles andere bleibt intern).
class Hinweis extends Error {}
const nein = (t) => { throw new Hinweis(t); };

// Dateien können von Hand geändert oder halb kopiert sein: nur vollständige Einträge zählen, der Rest stört nicht.
const istText = (...w) => w.every((x) => typeof x === 'string');
const istWer = (p) => !!p && istText(p.id, p.name);
const istZeit = (z) => istText(z) && !Number.isNaN(Date.parse(z));
function gueltig(e, id) {
  if (!e || typeof e !== 'object' || e.id !== id || !istWer(e.von)) return null;
  if (VORSCHLAG_RE.test(id)) return istText(e.text, e.stand) && istZeit(e.zeit) && ['handbuch', 'notiz'].includes(e.ziel) ? { ...e, agent: istText(e.agent) ? e.agent : '' } : null;
  if (!istText(e.titel, e.text) || !istZeit(e.angelegt) || !Object.values(STAND).includes(e.stand)) return null;
  const bearbeiter = istWer(e.bearbeiter) ? e.bearbeiter : null;
  if (e.stand === STAND.arbeit && !bearbeiter) return null;
  const meldungen = (Array.isArray(e.meldungen) ? e.meldungen : []).filter((m) => m && istWer(m.von) && istText(m.text, m.stand, m.zeit))
    .map((m) => ({ ...m, ablageort: istText(m.ablageort) ? m.ablageort : '' }));
  return { ...e, kunde: istText(e.kunde) ? e.kunde : '', bearbeiter, meldungen };
}

module.exports = function auftragsliste(basis) {
  const ordner = { auftraege: path.join(basis, 'auftraege'), vorschlaege: path.join(basis, 'vorschlaege'), archiv: path.join(basis, 'archiv') };
  let uebersicht = null; // id -> Kurzfassung samt Ordner; null = noch nicht eingelesen
  let neuheiten = []; // { art, person, zeit }: für die Tagesgrenze, auch wenn der Eintrag schon weg ist

  const pfad = (wo, id) => path.join(ordner[wo], `${id}.json`);
  const erledigt = (e) => (e.id[0] === 'a' ? e.stand === STAND.fertig || e.stand === STAND.zurueck : e.stand !== 'offen' && e.stand !== EINTRAGEN);
  const platz = (e) => (erledigt(e) ? 'archiv' : e.id[0] === 'a' ? 'auftraege' : 'vorschlaege');
  const druck = (titel, text, kunde) => crypto.createHash('sha256').update(JSON.stringify([titel, text, kunde])).digest('hex');
  function merken(e, wo) {
    uebersicht.set(e.id, e.id[0] === 'a'
      ? { wo, id: e.id, titel: e.titel, kunde: e.kunde, stand: e.stand, von: e.von, bearbeiter: e.bearbeiter, angelegt: e.angelegt, meldungen: e.meldungen.length, druck: druck(e.titel, e.text, e.kunde) }
      : { wo, ...e });
  }

  function lesen(wo, id) {
    const e = gueltig(JSON.parse(fs.readFileSync(pfad(wo, id), 'utf8')), id);
    if (!e) throw new Error('unvollständig');
    return e;
  }
  function schreiben(wo, e) {
    fs.mkdirSync(ordner[wo], { recursive: true, mode: 0o700 });
    const ziel = pfad(wo, e.id);
    const tmp = `${ziel}.tmp`;
    const fd = fs.openSync(tmp, 'w', 0o600);
    try { fs.writeFileSync(fd, JSON.stringify(e, null, 2)); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    fs.renameSync(tmp, ziel);
  }
  function umziehen(e, von) {
    const nach = platz(e);
    if (nach === von) return von;
    fs.mkdirSync(ordner[nach], { recursive: true, mode: 0o700 });
    fs.renameSync(pfad(von, e.id), pfad(nach, e.id));
    return nach;
  }
  // Erst am alten Platz fertig schreiben, dann umziehen. Klappt nur der Umzug nicht, holt ihn der nächste Start nach.
  function sichern(e) {
    let wo = uebersicht.get(e.id)?.wo || platz(e);
    schreiben(wo, e);
    try { wo = umziehen(e, wo); } catch (err) { console.error('Bertfinity: Eintrag nicht ins Archiv verschoben:', e.id, err.code); }
    merken(e, wo);
  }

  function einlesen() {
    if (uebersicht) return;
    uebersicht = new Map();
    neuheiten = [];
    for (const wo of ['auftraege', 'vorschlaege', 'archiv']) {
      let namen = [];
      try { namen = fs.readdirSync(ordner[wo]); } catch { /* noch keiner */ }
      for (const n of namen) {
        const id = n.slice(0, -5);
        if (!n.endsWith('.json') || !(AUFTRAG_RE.test(id) || VORSCHLAG_RE.test(id))) continue;
        try {
          const e = lesen(wo, id);
          merken(e, umziehen(e, wo));
          const zeit = Date.parse(e.angelegt || e.zeit);
          if (Date.now() - zeit < TAG) neuheiten.push({ art: id[0], person: e.von.id, zeit });
        } catch (err) { console.error('Bertfinity: Eintrag übersprungen:', id, err.code || err.message); }
      }
    }
  }
  const alle = (art) => { einlesen(); return [...uebersicht.values()].filter((e) => e.id[0] === art); };
  const imArchiv = () => { einlesen(); let n = 0; for (const e of uebersicht.values()) if (e.wo === 'archiv') n++; return n; };

  function neueId(vor) {
    for (;;) { const id = `${vor}-${crypto.randomBytes(4).toString('hex')}`; if (!uebersicht.has(id) && !Object.keys(ordner).some((wo) => fs.existsSync(pfad(wo, id)))) return id; }
  }
  const jetzt = () => new Date().toISOString();
  const wer = (p) => ({ id: p.id, name: p.name });
  function feld(wert, name, max, { pflicht = false, zeilen = false } = {}) {
    if (wert == null) wert = '';
    if (typeof wert !== 'string') nein(`„${name}“ muss Text sein.`);
    const t = zeilen ? saeubern(wert).trim() : einzeilig(wert);
    if (pflicht && !t) nein(`„${name}“ fehlt.`);
    if (t.length > max) nein(`„${name}“ ist zu lang (höchstens ${max} Zeichen).`);
    return t;
  }
  // Grenze je Person und Tag: gegen Agenten, die in einer Schleife anlegen (und wieder zurückziehen).
  function tagesgrenze(art, person, max, was) {
    neuheiten = neuheiten.filter((n) => Date.now() - n.zeit < TAG);
    if (neuheiten.filter((n) => n.art === art && n.person === person.id).length >= max) nein(`Mehr als ${max} ${was} in 24 Stunden gehen nicht. Bitte morgen wieder.`);
    if (imArchiv() >= MAX.archiv) nein('Die Ablage im Büro ist voll. Bitte dort in Bertfinity Erledigtes aufräumen lassen.');
  }

  // ---------- Aufträge ----------
  const auftraege = () => alle('a').map(({ wo, druck: _d, ...a }) => a).sort((a, b) => b.angelegt.localeCompare(a.angelegt));
  function auftrag(id) {
    if (typeof id !== 'string' || !AUFTRAG_RE.test(id)) nein('Diese Auftragsnummer gibt es nicht.');
    einlesen();
    const k = uebersicht.get(id);
    if (!k) nein('Diesen Auftrag gibt es nicht (mehr).');
    try { return lesen(k.wo, id); } catch (e) {
      uebersicht.delete(id); // von Hand gelöscht oder beschädigt
      if (e.code === 'ENOENT') nein('Diesen Auftrag gibt es nicht (mehr).');
      nein('Dieser Auftrag ist im Büro nicht mehr lesbar.');
    }
  }

  function ablegen(person, a) {
    const titel = feld(a.titel, 'titel', MAX.titel, { pflicht: true });
    const text = feld(a.text, 'text', MAX.text, { pflicht: true, zeilen: true });
    const kunde = feld(a.kunde, 'kunde', MAX.kunde);
    const da = alle('a');
    const d = druck(titel, text, kunde);
    const doppelt = da.find((x) => x.von.id === person.id && x.druck === d && Date.now() - Date.parse(x.angelegt) < DOPPELT);
    if (doppelt) return { auftrag: auftrag(doppelt.id), schonDa: true };
    tagesgrenze('a', person, MAX.amTag, 'neue Aufträge');
    const offen = da.filter((x) => x.wo === 'auftraege');
    if (offen.length >= MAX.offen) nein('Die Auftragsliste ist voll. Bitte im Büro alte Aufträge in Bertfinity löschen.');
    if (offen.filter((x) => x.von.id === person.id).length >= MAX.jePerson) nein(`Du hast schon ${MAX.jePerson} unerledigte Aufträge in der Liste.`);
    const neu = { id: neueId('a'), titel, text, kunde, von: wer(person), angelegt: jetzt(), stand: STAND.offen, bearbeiter: null, meldungen: [] };
    sichern(neu);
    neuheiten.push({ art: 'a', person: person.id, zeit: Date.now() });
    return { auftrag: neu };
  }

  function uebernehmen(person, { id }) {
    const a = auftrag(id);
    if (a.stand === STAND.arbeit && a.bearbeiter.id === person.id) return { auftrag: a, schonDa: true };
    if (a.stand === STAND.arbeit) nein(`${a.bearbeiter.name} arbeitet schon an diesem Auftrag.`);
    if (a.stand !== STAND.offen) nein(`Dieser Auftrag ist ${a.stand}, er lässt sich nicht übernehmen.`);
    a.stand = STAND.arbeit;
    a.bearbeiter = wer(person);
    a.uebernommen = jetzt();
    sichern(a);
    return { auftrag: a };
  }

  function melden(person, x) {
    const a = auftrag(x.id);
    if (a.bearbeiter?.id !== person.id) nein(a.bearbeiter ? `Diesen Auftrag hat ${a.bearbeiter.name} übernommen, nur ${a.bearbeiter.name} kann dazu melden.` : 'Übernimm den Auftrag zuerst, dann kannst du dazu melden.');
    const stand = x.stand;
    if (![STAND.arbeit, STAND.fertig, STAND.offen].includes(stand)) nein('„stand“ muss „in Arbeit“, „fertig“ oder „offen“ (zurückgeben) sein.');
    const text = feld(x.text, 'text', MAX.meldung, { pflicht: true, zeilen: true });
    const ablageort = feld(x.ablageort, 'ablageort', MAX.ablageort);
    const letzte = a.meldungen.at(-1);
    if (letzte && letzte.von.id === person.id && letzte.text === text && letzte.stand === stand && letzte.ablageort === ablageort && Date.now() - Date.parse(letzte.zeit) < DOPPELT) return { auftrag: a, schonDa: true };
    if (a.meldungen.length >= MAX.meldungen || a.meldungen.reduce((n, m) => n + m.text.length, text.length) > MAX.meldungenZeichen) nein('Zu diesem Auftrag gibt es schon sehr viele Meldungen. Bitte leg einen neuen an.');
    a.meldungen.push({ zeit: jetzt(), von: wer(person), stand, text, ablageort });
    a.stand = stand;
    if (stand === STAND.offen) a.bearbeiter = null;
    sichern(a);
    return { auftrag: a };
  }

  function zurueckziehen(person, { id }) {
    const a = auftrag(id);
    if (a.von.id !== person.id) nein(`Diesen Auftrag hat ${a.von.name} abgelegt. Zurückziehen kann ihn nur, wer ihn abgelegt hat.`);
    if (a.stand === STAND.zurueck) return { auftrag: a, schonDa: true };
    if (a.stand === STAND.fertig) nein('Dieser Auftrag ist schon fertig.');
    if (a.stand === STAND.arbeit && a.bearbeiter.id !== person.id) nein(`${a.bearbeiter.name} arbeitet schon daran. Sprecht euch bitte ab.`);
    a.stand = STAND.zurueck;
    a.bearbeiter = null;
    sichern(a);
    return { auftrag: a };
  }

  // Nur aus Bertfinity: hängen gebliebenen Auftrag wieder für alle öffnen (z. B. Person gesperrt).
  function freigeben(id) {
    const a = auftrag(id);
    if (a.stand !== STAND.arbeit) nein('Dieser Auftrag ist gerade nicht in Arbeit.');
    a.stand = STAND.offen;
    a.bearbeiter = null;
    sichern(a);
    return { auftrag: a };
  }
  // Nur aus Bertfinity. papierkorb(pfad) räumt weg; erst wenn das geklappt hat, verschwindet der Eintrag hier.
  async function loeschen(id, papierkorb) {
    auftrag(id);
    await papierkorb(pfad(uebersicht.get(id).wo, id));
    uebersicht.delete(id);
  }
  // Alles Erledigte als ein Ordner in den Papierkorb. Geht das nicht, liegt danach alles wieder an seinem Platz.
  async function aufraeumen(papierkorb) {
    einlesen();
    const weg = [...uebersicht.values()].filter((e) => e.wo === 'archiv').map((e) => e.id);
    if (!weg.length) return 0;
    const d = new Date();
    const zwei = (n) => String(n).padStart(2, '0');
    const paket = path.join(basis, `Erledigte Auftraege ${d.getFullYear()}-${zwei(d.getMonth() + 1)}-${zwei(d.getDate())} ${zwei(d.getHours())}-${zwei(d.getMinutes())}-${zwei(d.getSeconds())}`);
    fs.renameSync(ordner.archiv, paket);
    try { await papierkorb(paket); } catch (err) {
      fs.mkdirSync(ordner.archiv, { recursive: true, mode: 0o700 });
      for (const n of fs.readdirSync(paket)) if (!fs.existsSync(path.join(ordner.archiv, n))) fs.renameSync(path.join(paket, n), path.join(ordner.archiv, n));
      try { fs.rmdirSync(paket); } catch { /* nicht leer: bleibt liegen */ }
      throw err;
    }
    for (const id of weg) uebersicht.delete(id);
    return weg.length;
  }

  // ---------- Vorschläge für Lehren ----------
  const vorschlaege = () => alle('v').filter((v) => v.wo === 'vorschlaege').map(({ wo, ...v }) => v).sort((a, b) => a.zeit.localeCompare(b.zeit));
  function vorschlagen(person, { text, ziel, agent }) {
    const t = feld(text, 'text', MAX.lehre, { pflicht: true });
    const offen = vorschlaege();
    const doppelt = offen.find((v) => v.von.id === person.id && v.text === t && v.ziel === ziel && v.agent === (agent || ''));
    if (doppelt) return { vorschlag: doppelt, schonDa: true };
    if (offen.filter((v) => v.von.id === person.id).length >= MAX.jePerson) nein('Es warten schon sehr viele Vorschläge von dir. Bitte erst im Büro durchsehen lassen.');
    tagesgrenze('v', person, MAX.vorschlaegeAmTag, 'Vorschläge');
    const neu = { id: neueId('v'), text: t, ziel, agent: agent || '', von: wer(person), zeit: jetzt(), stand: 'offen' };
    sichern(neu);
    neuheiten.push({ art: 'v', person: person.id, zeit: Date.now() });
    return { vorschlag: neu };
  }
  // Entscheiden: verwerfen, oder mit eintragen(v) ins Wissen. schonDrin(v) sagt, ob die Zeile dort schon steht: Bricht
  // es nach dem Eintragen ab, steht der Vorschlag weiter in der Liste, wird beim nächsten Klick aber nicht doppelt eingetragen.
  function entscheiden(id, { eintragen, schonDrin } = {}) {
    if (typeof id !== 'string' || !VORSCHLAG_RE.test(id)) nein('Diesen Vorschlag gibt es nicht.');
    einlesen();
    const k = uebersicht.get(id);
    if (!k || k.wo !== 'vorschlaege') nein('Dieser Vorschlag ist schon erledigt.');
    const v = lesen('vorschlaege', id);
    if (eintragen) {
      const unterbrochen = v.stand === EINTRAGEN;
      if (!unterbrochen) sichern({ ...v, stand: EINTRAGEN });
      if (!unterbrochen || !schonDrin(v)) {
        try { eintragen(v); } catch (e) { try { sichern({ ...v, stand: 'offen' }); } catch { /* bleibt vorgemerkt */ } throw e; }
      }
    }
    sichern({ ...v, stand: eintragen ? 'übernommen' : 'verworfen', entschieden: jetzt() });
  }

  return {
    auftraege, auftrag, ablegen, uebernehmen, melden, zurueckziehen, freigeben, loeschen, aufraeumen, imArchiv, vorschlaege, vorschlagen, entscheiden,
    vergessen: () => { uebersicht = null; }, // beim nächsten Zugriff neu einlesen
  };
};
module.exports.Hinweis = Hinweis;
module.exports.STAND = STAND;
module.exports.MAX = MAX;
