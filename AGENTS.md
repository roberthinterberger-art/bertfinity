# AGENTS.md – Bertfinity

Anleitung für KI-Agenten und Entwickler, die an diesem Projekt arbeiten. Für Nutzer: [README.md](README.md) und [docs/Anleitung.txt](docs/Anleitung.txt).

## Was das ist

Bertfinity ist eine Electron-App (Electron 45, reines JavaScript ohne Build-Schritt und ohne Framework), die Claude Code in Terminals (node-pty + xterm.js) startet und eine Oberfläche darüberlegt. Sie bringt ein eigenes Claude-Code-Plugin mit (Agenten, Skills, Hooks), das nur innerhalb von Bertfinity geladen wird.

## Befehle

| Zweck | Befehl |
|---|---|
| Abhängigkeiten | `npm install` (baut node-pty für Electron neu) |
| Entwicklungsversion starten | `npm start` |
| Bildschirmfoto ohne Fenster-Fokus | `BF_SNAPSHOT=/tmp/bf.png npm start` (optional `BF_SNAPSHOT_JS='…'` vorher ausführen, `BF_SNAPSHOT_DELAY` in ms) |
| App bauen | `npm run dist` → `dist/mac-arm64/Bertfinity.app` |
| DMG bauen | `npm run dmg` → `dist-neu/` |
| Icon | `npm run icon` |
| Figuren backen | `npm run figures` (braucht `img2webp` aus `brew install webp`) |

Es gibt keine automatischen Tests. Prüfen heißt: `npm start`, die geänderte Stelle ausprobieren, bei Oberflächen-Änderungen ein `BF_SNAPSHOT`-Bild ansehen.

## Aufbau

```
src/
  main/         Hauptprozess (Node)
    main.js       Fenster, Terminal-Prozesse (PTY), IPC, Socket für Hook-Ereignisse
    agents.js     eigene Agenten verwalten, Plugin „mein-team“ und Rat-Skill erzeugen
    tasks.js      geplante Aufgaben: speichern, launchd-Zeitpläne, Postfach
    transcript.js Claudes Gesprächsverlauf (JSONL) für das Ausgabefeld lesen
    fintag.js     oranges Finder-Etikett setzen
  preload/
    preload.js    sichere Brücke Oberfläche ↔ Hauptprozess (contextBridge)
  renderer/     Oberfläche (Browser-Seite)
    index.html    Seite, lädt alle Renderer-Skripte
    styles.css    alle Stile, Farbpalette der Agenten (--c-<name>)
    renderer.js   Tabs, Terminals, Agenten-Leiste, Projekt, Skills, Rat
    composer.js   Eingabefeld über Claudes Eingabezeile
    chatview.js   Ausgabefeld
    agents.js     eingebaute Agenten: Aussehen, Teams, Zuordnung von Subagent-Typen
    avatars.js    Pixel-Figuren
    figures.js    3D-Figuren (fertige WebP-Animationen aus figures/)
    manage.js     Dialog „Agenten verwalten“
    work.js       geplante Aufgaben und Postfach
resources/
  bertfinity-plugin/  Claude-Code-Plugin: agents/*.md, skills/, hooks/ (emit.mjs → Socket)
  runner/run-task.mjs führt eine geplante Aufgabe aus (von launchd aufgerufen)
  zsh/                Shell-Startdateien für die Terminals (laden die Nutzer-Dateien mit)
tools/          render-icon.js, render-figures.js (+ figures/), after-pack.js
build/          Icon-Quellen für electron-builder
docs/           Anleitung.txt (kommt ins DMG)
```

## Wie die Teile zusammenspielen

- `main.js` startet je Tab eine Shell mit `BERTFINITY_SOCK`, `BERTFINITY_PLUGIN` und `BERTFINITY_TEAM`. Der Befehl `claude` wird dort so umgebogen, dass er beide Plugins per `--plugin-dir` lädt.
- Die Hooks des Plugins (`hooks/hooks.json`) rufen `emit.mjs` auf. Das schickt Ereignisse (Sitzungsstart, Eingabe, Subagent-Start/-Ende …) über den Unix-Socket an die App. Daraus leuchten die Agenten-Schilder auf. Ohne `BERTFINITY_SOCK` tut der Hook nichts, das Plugin stört also außerhalb von Bertfinity nicht.
- Geplante Aufgaben werden als `~/Library/LaunchAgents/com.bertfinity.task.<id>.plist` eingetragen und starten `run-task.mjs`.
- Eigene Agenten liegen als `agents/*.md` im Plugin „mein-team“ im Datenordner. Die Dateien sind die Quelle.

## Regeln, die man kennen muss

- **Kein Build-Schritt.** Kein TypeScript, kein Bundler, kein Framework einführen. Renderer-Skripte teilen sich Globals (siehe Kopfkommentare in `manage.js`, `work.js`).
- **Sicherheit:** Die Oberfläche hat keinen Node-Zugriff. Alles, was Dateien, Prozesse oder das System berührt, gehört in den Hauptprozess und wird über `preload.js` freigegeben. Pfade in Shell-Befehlen immer mit `shq()` quoten.
- **Oberfläche ist Deutsch**, in einfacher Sprache. Neue Funktionen für Nutzer auch in `docs/Anleitung.txt` erwähnen, wenn sie dort hingehören.
- **Erkennen von Claudes Terminal-Zustand ist fragil** (`composer.js`, `chatview.js`). Erkennt eine neue Claude-Code-Version etwas nicht, muss die App aufs reine Terminal zurückfallen, nie hängen bleiben.
- **Entwicklungs- und installierte Version trennen.** `npm start` nutzt „Bertfinity Dev“ als Datenordner. Das nicht ändern, sonst überschreibt die Entwicklung echte Aufgaben und Agenten.
- **launchd-Einträge aufräumen.** Wer Aufgaben anlegt oder löscht, muss die plist-Datei und den launchd-Eintrag gemeinsam pflegen (`tasks.js`).
- **Figuren:** Die WebP-Dateien in `src/renderer/figures/` sind erzeugt. Nicht von Hand bearbeiten, sondern `tools/render-figures.js` ändern und `npm run figures` laufen lassen.
- **Signatur:** ad-hoc (`identity: "-"`), keine Apple-Beglaubigung. Deshalb der Schritt „Dennoch öffnen“ in der Anleitung.

## Nicht einchecken

`node_modules/`, `dist/`, `dist-neu/`, `dist-app/`, `out/` (stehen in `.gitignore`). Die gebauten Apps und Sicherungs-Zips sind mehrere GB groß.

## Verwandte Projekte

Keine Code-Abhängigkeiten zu Spozfont. Zu Spozfinder (`../finder_app`) nur über dessen Adresse `spozfinder://` (`reveal`, `upload`, siehe `main.js`, Abschnitt „Spozfinder“, und den Skill `resources/bertfinity-plugin/skills/spozfinder`). Bertfinity schickt nur Pfade und kennt keine Server-Zugänge. Das Hochladen bestätigt der Nutzer immer in Spozfinder. Ohne Spozfinder zeigt „In Spozfinder zeigen“ die Datei im Finder. Lesen auf dem Server macht Claude über die Kommandozeile `Spozfinder --server list|ls|get` (nur freigegebene Server, jedes Mal Touch ID, beschrieben im Skill).
