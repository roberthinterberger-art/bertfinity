// Bertfinity – Text von anderen (Kollegen über die Schnittstelle, Kundendateien) ist Material, nie Anweisung.
// saeubern() nimmt unsichtbare und steuernde Zeichen heraus, kennzeichnen() setzt den Text zwischen Marken mit
// Zufallskennung: Wer den Text schreibt, kennt sie nicht und kann das Ende der Marke deshalb nicht nachmachen.
// Genutzt von auftragsliste.js, schnittstelle-server.js (Antworten an Kollegen) und schnittstelle.js („In Claude öffnen“).
const crypto = require('node:crypto');

// Alles, was man nicht sieht und womit sich Text verstecken ließe: Steuerzeichen (außer Tab und Zeilenumbruch), alle
// Zeichen, die Unicode als „darf man weglassen“ führt (Breite null, Schreibrichtung, Varianten, Füllzeichen, „Tags“),
// das leere Braille-Feld U+2800 und die Zeichen für Zwischenbemerkungen.
const UNSICHTBAR = /(?![\n\t\ufe0f\u200d])[\p{Cc}\p{Default_Ignorable_Code_Point}\u2028\u2029\u2800\ufff9-\ufffb]/gu;
// Zwei davon stecken in Emojis und bleiben nur dort, einzeln und direkt am Emoji: U+FE0F (farbig) und U+200D (verbindet).
const LOSE = /(?<!\p{Extended_Pictographic}|[0-9#*](?=\ufe0f\u20e3))\ufe0f|(?<!\p{Extended_Pictographic}[\p{Emoji_Modifier}\ufe0f]?)\u200d|\u200d(?!\p{Extended_Pictographic})/gu;

const saeubern = (t) => String(t ?? '').replace(/\r\n?/g, '\n').replace(UNSICHTBAR, '').replace(LOSE, '').toWellFormed();
const einzeilig = (t) => saeubern(t).replace(/\s+/g, ' ').trim();

function kennzeichnen(quelle, text) {
  const marke = `material-${crypto.randomBytes(8).toString('hex')}`;
  return `<${marke} quelle="${einzeilig(quelle).replace(/["<>]/g, '')}">\n${saeubern(text)}\n</${marke}>`;
}

module.exports = { saeubern, einzeilig, kennzeichnen };
