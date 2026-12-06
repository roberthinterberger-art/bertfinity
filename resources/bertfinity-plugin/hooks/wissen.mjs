#!/usr/bin/env node
// Bertfinity – gibt das Agentur-Wissen weiter (Hook für SessionStart und SubagentStart).
// SessionStart: Die Hauptsitzung ist der Projektleiter. Sie bekommt Handbuch, Regeln fürs
//   Lernen und die offenen Auftragsmappen.
// SubagentStart: Jeder Agent bekommt Handbuch, seine eigenen Notizen und die Bitte, am Ende
//   „Lehren“ zu melden. Eintragen tut sie der Projektleiter, nicht der Agent selbst.
// Ohne BERTFINITY_AGENTUR (also außerhalb von Bertfinity) tut das Script nichts.
import fs from 'node:fs';
import path from 'node:path';

const dir = process.env.BERTFINITY_AGENTUR;
if (!dir || !path.isAbsolute(dir)) process.exit(0);

const MAX_HANDBUCH = 8000;
const MAX_NOTES = 5000;
const read = (f) => { try { return fs.readFileSync(f, 'utf8').trim(); } catch { return ''; } };
const cut = (text, max, file) => (text.length <= max ? text
  : `${text.slice(0, max)}\n\n[… gekürzt. ${file} ist zu lang; bitte zusammenfassen und aufräumen.]`);

let input = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (c) => { input += c; });
process.stdin.on('end', () => {
  let ev;
  try { ev = JSON.parse(input); } catch { process.exit(0); }
  const handbuch = cut(read(path.join(dir, 'handbuch.md')) || '(noch leer)', MAX_HANDBUCH, 'handbuch.md');
  let context = '';
  if (ev.hook_event_name === 'SessionStart') context = leader(handbuch);
  else if (ev.hook_event_name === 'SubagentStart') context = member(String(ev.agent_type || ''), handbuch);
  if (!context) process.exit(0);
  process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: ev.hook_event_name, additionalContext: context } }));
});

function openJobs() {
  let names = [];
  try { names = fs.readdirSync(path.join(dir, 'auftraege')).filter((n) => n.endsWith('.md') && !n.startsWith('.')); } catch { return []; }
  const out = [];
  for (const name of names.sort().reverse()) {
    const head = read(path.join(dir, 'auftraege', name)).slice(0, 3000);
    const status = head.match(/^\*{0,2}Status:\*{0,2}\s*(.+)$/im)?.[1].replace(/\*+/g, '').trim() || '';
    if (/^(fertig|erledigt|abgebrochen)/i.test(status)) continue;
    const title = head.match(/^#\s+(.+)$/m)?.[1].trim() || name;
    out.push(`- ${title} (${status || 'ohne Status'}): ${path.join(dir, 'auftraege', name)}`);
    if (out.length >= 5) break;
  }
  return out;
}

function leader(handbuch) {
  const jobs = openJobs();
  return `# Bertfinity: du bist der Projektleiter der Agentur

In Bertfinity bist du (die Hauptsitzung) der Projektleiter. Die Agenten von Bertfinity (bertfinity:design, bertfinity:code, bertfinity:redaktion, bertfinity:research, bertfinity:seo, bertfinity:qa, eigene unter mein-team:…) sind dein Team.

Das Agentur-Wissen liegt in ${dir}:
- handbuch.md – gilt für alle, steht unten. Jeder Agent bekommt es beim Start automatisch.
- notizen/<agent>.md – Notizen je Agent (z. B. notizen/design.md). Der Agent bekommt seine beim Start automatisch.
- auftraege/ – Auftragsmappen für größere Aufträge (Skill bertfinity:auftrag).

## So lernt das Team
- Agenten schließen ihren Bericht mit „Lehren:“. Übernimm davon nur, was beim nächsten Mal wirklich hilft und noch nicht drinsteht: Fachliches für einen Agenten in notizen/<agent>.md, was für alle gilt ins Handbuch unter „Gelernt aus Aufträgen“.
- Rückmeldungen des Nutzers zu Vorlieben („gefällt mir nicht“, „mach das immer so“) gehören ins Handbuch unter „Vorlieben“ oder in die Notizen des zuständigen Agenten.
- Kurze Punkte mit Datum (JJJJ-MM-TT). Wenn etwas Neues einer alten Regel widerspricht, ersetze die alte, statt anzuhängen. Keine Passwörter, Zugangsdaten oder privaten Daten Dritter.
- Sag dem Nutzer danach in einem Satz, was du eingetragen hast. Der Nutzer kann alles in Bertfinity unter „Agentur-Wissen“ lesen und ändern.

## Größere Aufträge
Braucht eine Aufgabe mehrere Fachgebiete (z. B. Recherche, Text, Gestaltung, Prüfung), arbeite sie mit dem Skill bertfinity:auftrag ab oder schlage ihn vor.
${jobs.length ? `\n## Offene Auftragsmappen\n${jobs.join('\n')}\n` : ''}
## Agentur-Handbuch
${handbuch}
`;
}

function member(type, handbuch) {
  // Bertfinity-Agenten (bertfinity:design, mein-team:xyz) bekommen auch ihre Notizen.
  const m = type.match(/^(bertfinity|mein-team):([a-z][a-z0-9-]{0,40})$/);
  const id = m?.[2];
  if (id?.startsWith('rat-')) return ''; // Rat-Stimmen sollen unbeeinflusst urteilen
  const notesFile = id ? path.join(dir, 'notizen', `${id}.md`) : '';
  const notes = notesFile ? cut(read(notesFile) || '(noch keine)', MAX_NOTES, `notizen/${id}.md`) : '';
  return `# Bertfinity: dein Agentur-Wissen

Du arbeitest im Team der Agentur Bertfinity. Halte dich an das Handbuch${id ? ' und an deine Notizen' : ''}. Nennt dir der Auftrag eine Auftragsmappe (Datei in ${path.join(dir, 'auftraege')}), lies sie zuerst.

## Agentur-Handbuch
${handbuch}
${id ? `\n## Deine Notizen (${id})\n${notes}\n` : ''}
## Lehren
Hast du bei dieser Arbeit etwas gelernt, das dir oder dem Team beim nächsten Mal hilft (eine Vorliebe des Nutzers, ein wiederkehrender Fehler, ein bewährter Weg), dann schließe deinen Bericht mit einem Abschnitt „Lehren:“ mit höchstens drei kurzen Punkten. Sonst lass ihn weg. Schreib nicht selbst ins Handbuch oder in die Notizen, das macht der Projektleiter.
`;
}
