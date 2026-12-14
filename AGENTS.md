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
| Release-Paket bauen | `npm run release` → `dist-release/Bertfinity.zip` (eigener Ordner, damit `dist/` mit der App des Nutzers unberührt bleibt) |
| Update-Ablauf testen | Kopie der App außerhalb des Projekts ablegen, in ihrer `Info.plist` die Version senken, mit „Spozfinder Signatur“ neu signieren (`codesign --force --deep --sign`), dann `BF_DATA_DIR=<leerer Ordner> BF_UPDATE_AUTOINSTALL=1 <Kopie>/Contents/MacOS/Bertfinity`: prüft sofort, lädt und tauscht ohne Rückfrage; Ablauf steht in der Konsole („Bertfinity-Update:“) |
| Icon | `npm run icon` |
| Figuren backen | `npm run figures` (braucht `img2webp` aus `brew install webp`) |

Es gibt keine automatischen Tests. Prüfen heißt: `npm start`, die geänderte Stelle ausprobieren, bei Oberflächen-Änderungen ein `BF_SNAPSHOT`-Bild ansehen.

## Aufbau

```
src/
  main/         Hauptprozess (Node)
    main.js       Fenster, Terminal-Prozesse (PTY), IPC, Socket für Hook-Ereignisse
    agents.js     eigene Agenten verwalten, Plugin „mein-team“ und Rat-Skill erzeugen
    wissen.js     Agentur-Wissen: Handbuch, Notizen je Agent, Auftragsmappen, Kunden (Datenordner/agentur)
    tasks.js      geplante Aufgaben: speichern, launchd-Zeitpläne, Postfach
    transcript.js Claudes Gesprächsverlauf (JSONL) für das Ausgabefeld lesen
    fintag.js     oranges Finder-Etikett setzen
    mitteilungen.js macOS-Mitteilung und Dock-Zahl, wenn ein Tab fertig ist, wartet oder scheitert (nur wenn das Fenster nicht vorn liegt); Menü „Mitteilungen“, Einstellung mitteilungen.json im Datenordner. Wann gemeldet wird, entscheidet renderer.js (notifyTab/markSeen)
    rueckfragen.js Menü „Rückfragen von Claude“: schreibt <Datenordner>/claude-einstellungen.json (Statuszeile + je nach Wahl permissions.ask für heikle Befehle bzw. defaultMode acceptEdits); `claude` in den Tabs bekommt sie per --settings über BERTFINITY_SETTINGS
    dateien.js    Dateiliste: Vorschaubilder (nativeImage.createThumbnailFromPath → PNG-data-URL, Cache nach Pfad+mtime, höchstens 3 gleichzeitig), Quick Look (win.previewFile), Öffnen (shell.openPath nur für die erlaubte Liste `OPEN_EXT`, nie ausführbar; sonst im Finder zeigen; Quick Look nur `LOOK_EXT`), Projektordner je Tab beobachten (fs.watch recursive, 300 ms gebündelt → files:changed)
    updater.js    Updates von GitHub-Releases prüfen, laden, Signatur prüfen, App austauschen
    lightroom.js  „Lightroom Classic verbinden …“: Plugin installieren/entfernen, Stufe Lesen/Ändern/Löschen (stufe.txt), Katalog-Sicherung, MCP-Datei für claude, Plugin-Prüfung und -Reparatur
  preload/
    preload.js    sichere Brücke Oberfläche ↔ Hauptprozess (contextBridge)
  renderer/     Oberfläche (Browser-Seite)
    index.html    Seite, lädt alle Renderer-Skripte
    styles.css    alle Stile, Farbpalette der Agenten (--c-<name>)
    renderer.js   Tabs, Terminals, Agenten-Leiste, Projekt, Skills, Rat
    composer.js   Eingabefeld über Claudes Eingabezeile
    chatview.js   Ausgabefeld
    agents.js     eingebaute Agenten: Aussehen, Teams, Zuordnung von Subagent-Typen (neuer eingebauter Agent: auch main/agents.js BUILTIN, avatars.js, styles.css --av-tint, hilfe.js TINT/CHIPS, work.js, tools/figures + render-figures.js KINDS hinten anhängen, wissen.mjs, Skill auftrag, runner/run-task.mjs, Hilfe-focus mit y: 0; ein eigener Agent mit dem neuen Kurznamen wird von migrateReserved umbenannt)
    avatars.js    Pixel-Figuren
    figures.js    3D-Figuren (fertige WebP-Animationen aus figures/)
    manage.js     Dialog „Agenten verwalten“
    wissen.js     Dialog „Agentur-Wissen“ (auch Kunden) und Knopf „Auftrag geben“
    hilfe.js      Hilfe (⌘?, Menü „Hilfe“): Themen mit Mini-Karte der App und Pixel-Szenen, „Zeig's mir“-Spot-Rundgang; Stile in hilfe.css
    work.js       geplante Aufgaben und Postfach
    about.js      „Über Bertfinity“ (App-Menü oder Klick aufs Logo #brand): Figur, Version, Angaben, Knöpfe zu Hilfe, Rundgang, Updates, GitHub, Spendenwand; seltener Spenden-Hinweis beim Start (`bf.spenden` in localStorage: 30 Tage nach erstem Start, dann alle 90 Tage, abschaltbar)
    lightroom.js  Einrichtung „Lightroom Classic verbinden“ (Dialog)
    spiel.js      Easter Egg: Jump-and-Run im eigenen Tab ohne PTY („easter egg“ im Eingabefeld), Stile in spiel.css; am Ende springt Bert (spiel/bert.png, Pixel-Porträt von Robert, 53×75, Hintergrund durchsichtig) aus dem Feuerwerk
resources/
  bertfinity-plugin/  Claude-Code-Plugin: agents/*.md, skills/, hooks/ (emit.mjs → Socket)
  runner/run-task.mjs führt eine geplante Aufgabe aus (von launchd aufgerufen)
  lightroom/          Bertfinity Fotobrücke: server/ (übersetztes lightroom-mcp + 10 Laufzeit-Pakete) und BertfinityFotobruecke.lrplugin (Lua). Erzeugt, nicht von Hand ändern: tools/lightroom/build.sh
  zsh/                Shell-Startdateien für die Terminals (laden die Nutzer-Dateien mit)
tools/          render-icon.js, render-figures.js (+ figures/), after-pack.js, lightroom/ (Patch + Bau der Fotobrücke)
build/          Icon-Quellen für electron-builder
docs/           Anleitung.txt (kommt ins DMG)
```

## Wie die Teile zusammenspielen

- `main.js` startet je Tab eine Shell mit `BERTFINITY_SOCK`, `BERTFINITY_PLUGIN` und `BERTFINITY_TEAM`. Der Befehl `claude` wird dort so umgebogen, dass er beide Plugins per `--plugin-dir` lädt.
- Die Hooks des Plugins (`hooks/hooks.json`) rufen `emit.mjs` auf. Das schickt Ereignisse (Sitzungsstart, Eingabe, Subagent-Start/-Ende …) über den Unix-Socket an die App. Daraus leuchten die Agenten-Schilder auf. Ohne `BERTFINITY_SOCK` tut der Hook nichts, das Plugin stört also außerhalb von Bertfinity nicht.
- Geplante Aufgaben werden als `~/Library/LaunchAgents/com.bertfinity.task.<id>.plist` eingetragen und starten `run-task.mjs`.
- Eigene Agenten liegen als `agents/*.md` im Plugin „mein-team“ im Datenordner. Die Dateien sind die Quelle (beim Teilen: `<ordner>/agenten/`, siehe unten).
- **Agentur-Wissen:** `<Datenordner>/agentur/` enthält `handbuch.md`, `notizen/<agent-id>.md` und `auftraege/*.md`. Terminals und geplante Aufgaben bekommen den Ordner als `BERTFINITY_AGENTUR`. Der Hook `hooks/wissen.mjs` (SessionStart, SubagentStart, UserPromptSubmit, synchron) gibt der Hauptsitzung Handbuch, Lernregeln und offene Mappen mit und jedem Agenten Handbuch und eigene Notizen (Rat-Stimmen bekommen nichts, damit sie unbeeinflusst urteilen). Agenten melden „Lehren“, eintragen tut sie nur der Projektleiter (Hauptsitzung). Der Skill `auftrag` regelt Mappe, Übergaben, QA-Schleife und Haltepunkte.
- **Handbuch-Themen:** `handbuch/<thema>.md` neben `handbuch.md` (lokal oder im gemeinsamen Ordner, gehört zum Teil `handbuch`). Das Handbuch ist die Karte (kurze Regeln), Ausführliches steht in Themen. `wissen.mjs` gibt nur die Liste (Titel aus `# …`, Pfad, höchstens 15, keine Verknüpfungen) an Projektleiter und Agenten, der Dialog „Agentur-Wissen“ zeigt sie in der Auswahl (`kind: 'thema'`). Pfad in `src/main/wissen.js` und `hooks/wissen.mjs` gleich halten.
- **Wissens-Check:** fest eingebaute geplante Aufgabe `claude-garten` (`garten: true`) in `tasks.js` (`garten:get/set/runNow`, nur über den Dialog „Agentur-Wissen“, `tasks:save` lehnt die ID ab, die Aufgabenliste von Claude blendet sie aus). `run-task.mjs` gibt ihr einen festen Auftrag, lässt sie im Agentur-Ordner nur lesen (gemeinsamer Ordner per `--add-dir`) und markiert den Bericht mit `garten: true`; im Postfach heißt der Knopf dann „Vorschläge durchgehen“. Sie ändert nie selbst etwas.
- **Kunden:** `<Datenordner>/agentur/kunden/<id>/` mit `marke.md` (erste Zeile `# Marke: <Name>`), `unterlagen/` und `beispiele/`. `kunden/zuordnung.json` merkt je Projektordner `"<id>"` oder `""` (bewusst keiner). Die Oberfläche meldet den Kunden jedes Tabs an `main` (`kunden:setTab`), das schreibt `agentur/.tabs/<tab>.json` mit `{ kunde }`: `"<id>"`, `""` = bewusst keiner, `null` = nichts gewählt. `.tabs/<tab>.gemeldet` (was Claude schon weiß) schreibt nur der Hook; beides wird beim App-Start geleert. `wissen.mjs` nimmt den Tab-Kunden, bei `null` die Zuordnung nach `cwd` (längster Pfad; so finden geplante Aufgaben und `cd projekt; claude` ihren Kunden), gibt Projektleiter und Agenten (nicht dem Rat) die Marke mit und meldet einen Kundenwechsel beim nächsten `UserPromptSubmit` genau einmal.
- **Gemeinsames Wissen (freiwillig):** `agentur/gemeinsam.json` (`{ ordner, handbuch, kunden, notizen, agenten, nurLesen }`) legt die angehakten Teile in einen geteilten Ordner (alles, was am Mac als Ordner erscheint: OneDrive, Dropbox, iCloud, Nextcloud, SMB …). `src/main/wissen.js` und `hooks/wissen.mjs` bestimmen die Pfade auf dieselbe Weise; wer einen davon ändert, ändert beide. Immer lokal bleiben `auftraege/`, `.tabs/` und `kunden/zuordnung.json`. Schreiben ist gesperrt bei „nur lesen“, fehlendem Ordner oder fehlenden Schreibrechten (`mustWrite`); der Hook sagt Claude dann, dass es dort nichts eintragen darf. Lehren aus dem Postfach gehen über `wissen.paths()`. `main` liest `gemeinsam.json` beim Start und beim Speichern über den Dialog, der Hook bei jedem Aufruf: Wer die Datei von Hand ändert, startet die App neu. Die Handbuch-Vorlage legt `main` im geteilten Ordner nur beim Einrichten an, nie bei jedem Öffnen, und überschreibt nie (`wx`). „Nur lesen“ ist für Claude im Terminal nur eine Bitte im Hook-Text; echte Sperre ist ein Leserecht in der Cloud.
- **Eigene Agenten teilen:** Teil `agenten` liegt in `<ordner>/agenten/*.md`; der Hook braucht ihn nicht. `wissen.js` meldet es per `team.setShared()` an `agents.js`. Claude lädt weiter `team-plugin/agents/` (fester Pfad); dorthin kopiert `mirror()` beim Start, beim Öffnen von „Agenten verwalten“ und jede Minute eine geprüfte Fassung (nur Felder aus `agentMd`, nie `permissionMode`, `hooks` usw.). Die bisherigen eigenen Agenten liegen solange in `<Datenordner>/agenten-vor-dem-teilen/` und kommen beim Abschalten zurück (`reconcile()`). Fehlt der Ordner `agenten/` (Cloud lädt noch), bleibt die letzte Kopie. Aufgaben eines fehlenden Agenten werden nur pausiert, gelöscht nur nach „Löschen“ im Dialog (`takeDeleted`). Löschen geht in den Papierkorb.
- **Lightroom Classic (Fotobrücke):** Quelle ist lightroom-mcp (MIT, Marcin Skalski) auf Commit dd61abf plus `tools/lightroom/lightroom-mcp.patch`; `tools/lightroom/build.sh` übersetzt den Server einmal (tsc aus dem Lockfile, npm ci ohne Skripte) und legt Server und Plugin nach `resources/lightroom` (eingecheckt, kein Build-Schritt der App). Ändern: Patch im Arbeitsklon anpassen, neu erzeugen, `build.sh` laufen lassen, QA vergleicht per `build.sh <leerer Ordner>` + `diff -r`. Updates von lightroom-mcp nur nach neuer QA-Prüfung. Sperren sitzen im Lua-Plugin (`BertfinityGuard.lua`, gekürzte `DISPATCH`-Tabelle), nicht nur im Server: Lesen geht immer, alles andere nur mit `stufe=aendern` (oder `loeschen`) in `stufe.txt` (schreibt nur `main/lightroom.js`), eingetragener vorhandener Katalog-Sicherung und einer Bestätigung im Lightroom-Dialog je Lightroom-Sitzung und Freigabe. Löschen (`DELETE_ACTIONS` in `BertfinityGuard.lua`: aus dem Katalog entfernen, Sammlung/Stichwort-Zweig/Schnappschuss/Masken/Reparatur löschen, Zurücksetzen, Rückgängig) zusätzlich nur mit `stufe=loeschen` (Häkchen „Löschen erlauben“, nur mit Ändern) und einer Bestätigung in Lightroom für genau diesen Aufruf (gleiche Aktion und Parameter, einmalig, höchstens 5 Minuten); der Server zeigt die Lösch-Werkzeuge nur mit `BERTFINITY_LR_LOESCHEN=1`. Dateien auf der Platte löscht keine Aktion. `main/lightroom.js` hält die Wahl im Speicher, prüft den installierten Plugin-Ordner (Hash aller Dateien, fs.watch spätestens nach 2 s + jede Minute): Weicht nur `stufe.txt` ab, wird nur sie zurückgeschrieben; sonst geht der ganze Ordner in den Papierkorb und wird neu kopiert (höchstens einmal je Minute). Der Ordnername `BertfinityFotobruecke.lrplugin` gehört Bertfinity, egal was in `Info.lua` steht (auch „Ausschalten“ räumt ihn immer weg). Laufen zwei Fassungen (Dev und installiert), verwaltet nur die mit der Sperrdatei `verwalter.lock` (PID, Prozess muss leben und Bertfinity/Electron heißen) im config-Ordner das Plugin; die andere zeigt das in der Einrichtung und ändert dort nichts. Eine Sicherung zählt nur als `<Katalogordner>/Bertfinity-Sicherung-JJJJ-MM-TT/*.lrcat` (geprüft in `lightroom.js` beim Laden und in `BertfinityGuard.lua`). Grenze: Die Sperren schützen vor Fehlgriffen und Token-Missbrauch, gegen einen böswilligen Claude mit freiem Bash hilft es nicht (der kann jedes Plugin nach Modules legen); dort ist das Menü „Rückfragen von Claude“ die eigentliche Bremse. Die Tabs bekommen den Server über `--mcp-config "$BERTFINITY_MCP"` (bei „aus“ oder fehlender Datei die leere `keine-mcp.json`, auch per `[[ -f ]]` in `.zshrc`/bash-Funktion, damit `claude` nie an der Datei scheitert) (steht vor `--settings`, weil `--mcp-config` mehrere Werte schluckt), `rueckfragen.js` ergänzt Erlaubt-Regeln für die Lese-Werkzeuge und Sperr-Regeln für Token, Plugin-Ordner und Einstellungen (nur Bremse). Geplante Aufgaben: `run-task.mjs` baut selbst eine Nur-Lesen-Einstellung, wenn `lightroom-mcp-lesen.json` existiert. Der Server läuft mit dem Node der App (`ELECTRON_RUN_AS_NODE`); Token, Socket und Sperre liegen im Ordner der Token-Datei (`LIGHTROOM_MCP_TOKEN_PATH` lenkt im Test alles um). Tests nie gegen Roberts echte Ordner: `BF_LR_MODULES`, `BF_LR_CONFIG`, `BF_DATA_DIR` auf den Scratchpad. Kein Adobe-Name im Plugin-Namen (Adobe Developer Terms 8.2(D)); Marke beim ersten Nennen „Adobe® Lightroom® Classic“.
- **Hook-Kontext höchstens ~9.000 Zeichen je Ausgabe:** Claude Code nimmt maximal 10.000 Zeichen `additionalContext`, darüber sieht Claude nur eine kurze Vorschau. `wissen.mjs` deckelt deshalb Marke (3.000), Dateilisten (10), Kundenliste (15) und Notizen; das Handbuch bekommt den Rest, gekürzt mit Hinweis auf die Datei. Wer dort Text ergänzt, muss das Budget mitdenken.

## Regeln, die man kennen muss

- **Kein Build-Schritt.** Kein TypeScript, kein Bundler, kein Framework einführen. Renderer-Skripte teilen sich Globals (siehe Kopfkommentare in `manage.js`, `work.js`).
- **Sicherheit:** Die Oberfläche hat keinen Node-Zugriff. Alles, was Dateien, Prozesse oder das System berührt, gehört in den Hauptprozess und wird über `preload.js` freigegeben. Pfade in Shell-Befehlen immer mit `shq()` quoten.
- **Oberfläche ist Deutsch**, in einfacher Sprache. Neue Funktionen für Nutzer auch in `docs/Anleitung.txt` erwähnen, wenn sie dort hingehören.
- **Erkennen von Claudes Terminal-Zustand ist fragil** (`composer.js`, `chatview.js`). Erkennt eine neue Claude-Code-Version etwas nicht, muss die App aufs reine Terminal zurückfallen, nie hängen bleiben. Findet das Eingabefeld Claudes Zeile in einem Gespräch nie, zeigt `composer.js` einmal je App-Start einen leisen Hinweis. `ensureClaude()` fügt nach 15 s ohne `SessionStart` nichts ein und zeigt einen Hinweis (`setNote`).
- **Hinweise über dem Terminal:** `setNote(tab, kind, text)` in `renderer.js` (`#tabNote`, `kind` = `err` | `warn` | `quiet`), nur `textContent`. StopFailure: `emit.mjs` gibt nur die Fehlerart `error` weiter (kein Fehlertext), `renderer.js` übersetzt sie über die Tabelle `FEHLER`. Socket-Fehler meldet `main.js` über `app:hookDown` / `hook:down`. Rot (`--off`) nur für Fehler, Ruhe ist grau (`--idle`).
- **Entwicklungs- und installierte Version trennen.** `npm start` nutzt „Bertfinity Dev“ als Datenordner. Das nicht ändern, sonst überschreibt die Entwicklung echte Aufgaben und Agenten.
- **launchd-Einträge aufräumen.** Wer Aufgaben anlegt oder löscht, muss die plist-Datei und den launchd-Eintrag gemeinsam pflegen (`tasks.js`).
- **Hilfe aktuell halten:** Wer Bedienelemente umbenennt, verschiebt oder neu einführt, passt die Themen in `hilfe.js` an (Texte, `show`-Selektoren für „Zeig's mir“, Rundgang `TOUR`, Karte `R`/`drawMini`). Die Hilfe-Figuren sind die Pixel-Figuren aus `avatars.js` (Zustand über `.px-work`/`.px-wait`, nicht über `.agent`, sonst greift `refreshLights()` sie an).
- **Figuren:** Die WebP-Dateien in `src/renderer/figures/` sind erzeugt. Nicht von Hand bearbeiten, sondern `tools/render-figures.js` ändern und `npm run figures` laufen lassen.
- **Signatur:** Seit 0.2.0 mit dem eigenen Zertifikat „Spozfinder Signatur“ (dasselbe wie bei Spozfinder und Spozfont), keine Apple-Beglaubigung. Deshalb der Schritt „Dennoch öffnen“ in der Anleitung. Das Zertifikat nicht wechseln oder umbenennen: Der Updater setzt eine neue Version nur ein, wenn sie dieselbe Designated Requirement erfüllt wie die laufende App.
- **Updates (`src/main/updater.js`):** Fragt beim Start höchstens alle 20 Stunden `api.github.com/repos/roberthinterberger-art/bertfinity/releases/latest` (abschaltbar im App-Menü, Einstellung in `update.json` im Datenordner). Selbst austauschen nur, wenn die geladene App mit `codesign --verify --deep --strict -R=<Anforderung der laufenden App>` besteht, dieselbe Bundle-ID hat und neuer ist. Diese Prüfung nie entfernen oder lockern. Die alte App kommt in den Papierkorb. Selbst gebaute Apps (`dist/mac-arm64` im Projekt) tauschen sich nicht aus. Der Neustart wartet per `/bin/sh -c` mit festem Befehlstext, Prozessnummer und Pfad nur als `$1`/`$2`.
- **Sicherheitsprüfung vor jedem Release:** Bevor eine neue Version veröffentlicht wird, prüft der Agent `bertfinity:qa` alle Änderungen seit dem letzten Release (`git diff vX.Y.Z..HEAD`) auf Sicherheit, vor allem Prompt Injection: Welcher Text gelangt neu zu Claude (Hooks, Skills, Agenten, Mappen), wer kann ihn schreiben (Kollegen über den geteilten Ordner, Kunden-Dateien, Webseiten in geplanten Aufgaben), dazu neue IPC-Kanäle, Shell-Befehle, `innerHTML`, Pfade und Verknüpfungen. Funde der Stufe „hoch“ werden vor dem Release behoben, der Rest wird dem Nutzer genannt.
- **Releases:** Version in `package.json` hochzählen, committen, `npm run release`, dann `gh release create vX.Y.Z dist-release/Bertfinity.zip <DMG>`. Der Anhang muss genau `Bertfinity.zip` heißen (darin `Bertfinity.app` oben, mit `ditto` gepackt, damit die Symlinks im Electron-Framework erhalten bleiben). Die Release-Notizen zeigt die App im Update-Fenster, also kurz und auf Deutsch.
- **Nie `npm run dist` oder `npm run release` mit Ausgabe nach `dist/` bauen, ohne zu fragen:** Dort liegt die App, mit der der Nutzer arbeitet.

- **Dateiliste (`renderTree` in `renderer.js`, `src/main/dateien.js`):** Klick markiert, Doppelklick/Enter öffnet, Leertaste = Quick Look, an Claude nur über den Knopf `.give` oder ⌘Enter (die Leertaste darf nie etwas an Claude geben). Die Oberfläche meldet je Tab den Projektordner (`files:watch`, erst nach dem Shell-Start; main nimmt nur den Ordner an, in dem es die Shell dieses Tabs gestartet hat, oder einen, der ihn enthält; beim Schließen von Tab/Projekt `files:unwatch`); `files:thumb` (Antwort `{ url }`, `{ none }` oder `{ retry }`), `files:quickLook`, `files:open` erlauben nur Pfade, deren realpath im Projektordner dieses Tabs liegt (Symlinks nach draußen fallen heraus). Vorschaubilder nur für eine feste Liste von Bild-, PDF- und Gestaltungsformaten, SVG mit Verweisen ins Netz bekommt keins; an die Oberfläche geht nur PNG als `data:` (CSP `img-src 'self' data:`), nie `file://` und nie SVG-Text. Nicht beobachtet werden versteckte Ordner (`.git`, `.bertfinity` …), `node_modules`, `dist*`, Zwischendateien, der Benutzerordner selbst und `/`. „Neu“/„geändert“ steht nur im Speicher der Oberfläche (je Projekt, laufende Sitzung). Bildkacheln im Ausgabefeld (`chatview.js`, `addShots`) nur per DOM und `img.src`.

- **Tabs und Gespräche über einen Neustart:** `renderer.js` merkt in `localStorage` `bf.tabs` (je Tab Projekt und `resume` = `{ id, cwd, transcript }` des letzten Gesprächs, in dem schon etwas steht; `cwd` kommt aus `emit.mjs`) und `bf.recent` (letzte Projekte, Auswahl „Zuletzt“). Beim Start öffnet `restoreTabs()` die Tabs wieder und startet `claude --resume <id>`, nur wenn die Verlaufsdatei noch existiert. Selbst geschlossene Tabs und Projekte kommen nicht zurück.

- **Projektstand:** „Stand merken“ (Knopf `#memoryBtn`, früher „Memory speichern“; und die Übergabe an Claude Desktop) ruft `memoryPrompt(tab)` in `renderer.js`: Hat der Tab einen Projektordner, legt `stand:prepare` (`main.js`) `<Projekt>/.bertfinity/` mit `.gitignore` (`*`) und `stand.md` an (nie im Benutzerordner oder darüber, nie überschreiben), und Claude hängt dort einen Eintrag `## JJJJ-MM-TT – Name` an (Name aus `id -F`). `hooks/wissen.mjs` sucht die Datei ab `cwd` aufwärts und gibt dem Projektleiter beim SessionStart das Ende (`MAX_STAND`, wird bei Platzmangel gekürzt). Spozfinder lässt `.bertfinity` beim Hochladen aus (`RemoteClient.skipOnUpload`).
- **Spendenwand:** GitHub-Discussion Nr. 1 (Rubrik „Show and tell“), Adresse fest in `main.js` (`app:openSpendenwand`). Geld geht nie an Robert: keine Spendenknöpfe, Bezahlfunktionen oder GitHub Sponsors einbauen (Bertfinity bleibt nicht-kommerziell). Der Hinweis bleibt selten und abschaltbar.

- **Lizenz:** Ab 0.2.20 PolyForm Shield 1.0.0 (`LICENSE`, `package.json` „SEE LICENSE IN LICENSE“), bis 0.2.19 MIT. Name, App-Symbol und Figuren sind ausgenommen (Figuren CC BY-NC-ND 4.0). Mitgelieferte fremde Skills behalten ihre Lizenzdatei; neue fremde Teile in `LICENSE` unter „Teile anderer“ nachtragen. Lizenz-Hinweis auch in `about.js` und README.

## Nicht einchecken

`node_modules/`, `dist/`, `dist-neu/`, `dist-app/`, `out/` (stehen in `.gitignore`). Die gebauten Apps und Sicherungs-Zips sind mehrere GB groß.

## Verwandte Projekte

Keine Code-Abhängigkeiten zu Spozfont; Claude nutzt dessen Kommandozeile `Spozfont --fonts` (abfragen; aktivieren nur nach Bestätigung im Spozfont-Fenster), beschrieben im Skill `resources/bertfinity-plugin/skills/spozfont`. Zu Spozfinder (`../finder_app`) nur über dessen Adresse `spozfinder://` (`reveal`, `upload`, siehe `main.js`, Abschnitt „Spozfinder“, und den Skill `resources/bertfinity-plugin/skills/spozfinder`). Bertfinity schickt nur Pfade und kennt keine Server-Zugänge. Das Hochladen bestätigt der Nutzer immer in Spozfinder. Ohne Spozfinder zeigt „In Spozfinder zeigen“ die Datei im Finder. Lesen auf dem Server macht Claude über die Kommandozeile `Spozfinder --server list|ls|get` (nur freigegebene Server, jedes Mal Touch ID, beschrieben im Skill).
