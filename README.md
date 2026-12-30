# Bertfinity – Die kleine Kreativagentur!

Terminal-Arbeitsumgebung rund um Claude Code für macOS, mit Agenten-Team, Skills und Rat. Electron-App, Apple Silicon (M1 oder neuer), macOS 13+.

Bertfinity startet Claude Code in Tabs mit echtem Terminal und legt eine freundlichere Oberfläche darüber: ein Eingabefeld, ein lesbares Ausgabefeld wie in der Claude-App, eine Agenten-Leiste mit Figuren, die zeigen, wer gerade arbeitet, und geplante Aufgaben, die Agenten regelmäßig im Hintergrund erledigen.

![Bertfinity bei der Arbeit an einem Beispielprojekt: oben die Agenten-Leiste, links die Dateiliste mit Vorschaubildern, in der Mitte das Gespräch mit Claude samt Flyer-Entwürfen, rechts die Skills](docs/bilder/bertfinity.png)

*Bertfinity mit einem (erfundenen) Flyer-Auftrag: Claude verteilt die Arbeit, die Figur des Design-Agenten leuchtet, solange er arbeitet. Entwürfe erscheinen direkt im Gespräch und in der Dateiliste.*

![Ziele-Graph eines Beispielprojekts: Ziele als Kugeln, grün jetzt machbar, orange wartet, grau erledigt; rechts das angewählte Ziel mit seinen Bedingungen](docs/bilder/ziele-graph.png)

*Der Ziele-Graph eines (erfundenen) Projekts: Jede Kugel ist ein Ziel, die Pfeile zeigen, was wovon abhängt. Rechts das angewählte Ziel mit „Fertig, wenn“.*

## Installieren (Nutzer)

Die neueste Version gibt es unter [Releases](https://github.com/roberthinterberger-art/bertfinity/releases). Siehe [docs/Anleitung.txt](docs/Anleitung.txt), diese Anleitung liegt auch im DMG.

Voraussetzung: Claude Code ist im Terminal installiert und angemeldet.

## Entwickeln

```bash
npm install          # baut node-pty passend zu Electron (postinstall)
npm start            # Entwicklungsversion starten
npm run dist         # App bauen → dist/mac-arm64/Bertfinity.app
npm run dmg          # DMG bauen → dist-neu/
npm run release      # Release-Paket → dist-release/Bertfinity.zip
npm run icon         # build/icon.svg → build/icon.icns
npm run figures      # 3D-Figuren als WebP-Animationen backen (braucht: brew install webp)
```

Die Entwicklungsversion nutzt eigene Daten (`~/Library/Application Support/Bertfinity Dev`) und kommt der installierten App nicht in die Quere.

## Funktionen

| Bereich | Was es kann |
|---|---|
| Tabs | Mehrere Terminals (PTY) mit Claude Code, Projektordner per Ziehen |
| Eingabefeld | Schreiben in einem Textfeld statt in der Terminal-Zeile, Vorschläge mit → oder Tab; Nachrichten, die während Claudes Arbeit geschickt werden, stehen bis zum Lesen als „Wartet“ da |
| Ausgabefeld | Claudes Gespräch lesbar dargestellt; das Terminal kommt bei Rückfragen und Freigaben nach vorn |
| Agenten-Leiste | Schilder mit Figuren (3D oder Pixel) pro Agent, zeigen „arbeitet“ und „wartet“ |
| Eigene Agenten | Anlegen, bearbeiten, ausblenden; daraus entsteht der Rat „Mein Team“ |
| Video-Agent | Cutter, Motion Designer und Regie: Schnitt-Rhythmus, Komposition, Motion Design, Logo-Animation; kann über die Brücke [Flue](https://github.com/SFKislev/Flue) (SFKislev, MIT) Adobe® Premiere Pro®, Adobe® After Effects® und Adobe® Audition® steuern, wenn beides installiert ist; dabei ändert er echte Projekte, also mit einer Kopie arbeiten. Weist auf Rechte hin (Musik, Schriften, Personen, KI-Kennzeichnung). Am besten mit den freiwilligen Video-Skills, siehe Anleitung |
| Bildbearbeiter | Im Design-Team: Freistellen, Farb- und Lichtkorrektur, Retusche, Composing, Ausgabe für Druck (ICC-Profile, CMYK), Web und Social; feste Seh-Prüfung (Proportion, Licht, Schatten, Perspektive, Kanten) vor jeder Abgabe. Steuert über [Flue](https://github.com/SFKislev/Flue) Adobe® Photoshop® 2027 (nie die Beta), schreibt Lightroom-Vorgaben (.xmp) zum Importieren. Mit den mitgelieferten Skills photo-editing-craft und color-management |
| Lightroom Classic verbinden | Freiwillig, standardmäßig aus: Menü „Bertfinity“ > „Lightroom Classic verbinden …“ richtet die Bertfinity Fotobrücke für Adobe® Lightroom® Classic ein (Plugin auf Knopfdruck, kein Download). Claude sucht im Katalog, sieht Fotos, Stichwörter und Entwicklung an und schlägt Vorgaben vor. Ändern (Bewertungen, Stichwörter, Sammlungen, Entwicklung) nur mit eigenem Häkchen: Bertfinity sichert vorher den Katalog, Lightroom fragt einmal nach. Löschen (aus dem Katalog entfernen, Stichwörter von Fotos nehmen, Sammlungen, Masken, Zurücksetzen) nur mit einem weiteren Häkchen, und Lightroom fragt vor jedem einzelnen Löschen nach; Bilddateien löscht Claude nie, Überschreiben ist gesperrt, Exporte nur nach Bilder › „Bertfinity Export“. Geplante Aufgaben dürfen nur lesen |
| 3D-Gestalter | Im Design-Team: 3D-Logos und -Schrift, Produkte, Material, Licht, Kamera, Haare und Fell, Animationen und kurze Filme, Modelle für Web (GLB) und 3D-Druck (STL). Rechnet mit einem installierten [Blender](https://www.blender.org) im Hintergrund, auch in geplanten Aufgaben, die Dateien ändern dürfen |
| Blender verbinden | Freiwillig, standardmäßig aus: Menü „Bertfinity“ > „Blender verbinden …“ lädt den offiziellen Connector von Blender Lab (feste Version, Prüfsumme) und baut die Erweiterung in Blender ein (ab 5.1). Claude arbeitet dann im offenen Blender. Der Connector führt beliebige Blender-Skripte aus, eine Sperre wie bei Lightroom gibt es nicht |
| Schnittstelle für Kollegen | Freiwillig, zunächst aus: Kollegen im selben Büronetz lesen mit ihrem eigenen Claude Code oder Cursor das Agentur-Wissen, nutzen eine gemeinsame Auftragsliste und schlagen Lehren vor (MCP, verschlüsselt, ein Schlüssel je Person, einzeln sperrbar). Du wählst, was sie lesen dürfen. Nichts startet von selbst, Bertfinity muss offen sein. Zugang nur für Macs. **Noch in Erprobung:** getestet bisher nur auf einem Mac mit Claude Code, noch nicht mit mehreren Macs im Büronetz und nicht mit Cursor |
| Rat | Mehrere Agenten beraten eine Frage und fassen eine Empfehlung zusammen |
| Agentur-Wissen | Handbuch für alle und Notizen je Agent; Claude und jeder Agent bekommen sie beim Start, Claude trägt ein, was das Team aus Aufträgen und deinen Rückmeldungen lernt. Lesen und ändern über das Buch-Symbol oben. Dort auch alle Auftragsmappen: die des offenen Projekts zuerst, die anderen eingeklappt; Claude bekommt beim Start nur die offenen Mappen dieses Projekts genannt |
| Kunden | Ein Kunde ist eine Marke: CD-Manual, Logos und Beispiele ablegen, Claude fasst daraus Farben, Schriften und Logo-Regeln zusammen. Je Tab wählbar, für wen gearbeitet wird; Claude und die Agenten halten sich dann an die Marke. Bertfinity merkt sich den Kunden je Projektordner |
| Wissen mit Kollegen teilen | Freiwillig: Kunden, Handbuch, Notizen und eigene Agenten in einen geteilten Ordner legen (OneDrive, Dropbox, Google Drive, iCloud Drive, Nextcloud, Synology, Netzlaufwerk oder eigener Server, alles was am Mac als Ordner erscheint). Einstellung „Nur lesen“ je Mac, Leserechte des Ordners werden erkannt, Konfliktkopien gemeldet. Ohne Einstellung bleibt alles auf dem eigenen Mac |
| Auftrag geben | Claude plant als Projektleiter einen größeren Auftrag, füllt vorab aus, was es ableiten kann (woran man „fertig“ erkennt, Kunde, Freiraum), führt eine Auftragsmappe, verteilt die Schritte an die Agenten, lässt das Team sich gegenseitig prüfen und nachbessern (höchstens fünf Runden), stellt am Anfang alle wichtigen Fragen gesammelt, fragt danach nur bei Wichtigem und immer vor dem Veröffentlichen, Hochladen oder Verschicken |
| Fortschritts-Streifen | Über dem Terminal zeigt ein Streifen den Plan des laufenden Auftrags: erledigt, läuft gerade (in der Farbe des Agenten), wartet auf dich, wartet auf einen anderen Schritt. Ein Klick öffnet die Auftragsmappe |
| Ziele-Graph | Knopf „Ziele“ neben dem Projektnamen: alle Ziele eines Projekts als drehbarer 3D-Graph (mit [3d-force-graph](https://github.com/vasturiano/3d-force-graph), MIT), jedes mit prüfbaren Bedingungen und Abhängigkeiten. Grün jetzt machbar, orange wartet, grau erledigt. Claude legt die Ziele an (`<Projekt>/.bertfinity/ziele.json`) und hakt sie nach Aufträgen ab; „Mit Claude weitermachen“ schlägt den nächsten Schritt vor, „Auftragsmappe öffnen“ zeigt den zugehörigen Auftrag. Die Idee mit Zielen, Bedingungen und Graph stammt von [matters.global](https://github.com/matthiasroder/matters.global) (Matthias Röder), Code ist keiner übernommen |
| Spozfinder | Projekt und Dateien in Spozfinder zeigen, über Spozfinder auf einen Server hochladen (immer mit Rückfrage dort), Dateinamen im Ausgabefeld anklickbar, Claude darf auf freigegebenen Servern lesen (jedes Mal Touch ID) |
| Spozfont | Claude kann deine Schriften abfragen (vorhanden, aktiv, was ein Dokument braucht) und sie aktivieren – nur nach deiner Bestätigung in Spozfont (ab Spozfont 1.2) |
| Geplante Aufgaben | Regelmäßig oder einmalig, laufen über launchd im Hintergrund, Berichte im Postfach, laufender Durchgang lässt sich stoppen. Mit Claude auch als Auftrag: Mappe, Haltepunkte mit OK im Postfach, Lehren als Vorschlag |
| Stand merken | Claude hält den Stand fest: privat in seinem Memory und den Projektstand zusätzlich in `<Projekt>/.bertfinity/stand.md` (für alle, die den Ordner haben, z. B. in der Cloud; bekommt Claude beim Start automatisch). Der Ordner bekommt das orange Finder-Etikett |
| Updates | Sucht einmal am Tag auf GitHub nach einer neuen Version, lädt sie auf Wunsch, prüft die Signatur und startet neu (abschaltbar im App-Menü) |
| Hilfe | Hilfe-Zentrale (⌘? oder Fragezeichen oben) mit Themen, Suche und kleinen Szenen mit den Pixel-Figuren, „Zeig's mir“ zeigt die Stelle in der App; beim ersten Start ein kurzer Rundgang |
| Browser / iPhone / Claude Desktop | Chrome mit „Claude in Chrome“ öffnen, Gespräch in der Claude-App am iPhone weiterführen (Claudes Remote Control, läuft weiter am Mac), Gespräch an Claude Desktop übergeben |
| Mit Codex weiter | Ist Claudes Limit erreicht, macht [Codex](https://github.com/openai/codex) von OpenAI in einem neuen Tab weiter: mit dem letzten Teil des Gesprächs, Projektstand, Handbuch und Kunde. Codex übernimmt dabei die Rollen deiner Agenten (liest deren Anweisung und Notizen), geschrieben wird im Eingabefeld. „Zurück zu Claude“ gibt Claude einen Bericht. Das Limit von Codex steht unter dem von Claude. Freiwillig, braucht Codex und ein ChatGPT-Konto; diese Daten gehen dann an OpenAI |

Für Agenten und Entwickler: siehe [AGENTS.md](AGENTS.md).

**Geplante Aufgaben und dein Claude-Konto:** Geplante Aufgaben starten Claude Code im Hintergrund mit deiner eigenen Anmeldung. Sie verbrauchen dein Claude-Kontingent und unterliegen den Bedingungen deines Anthropic-Kontos. Für viele oder sehr häufige Aufgaben ist eine Anmeldung mit API-Schlüssel besser geeignet als ein Abo.

## Spendenwand

Bertfinity ist kostenlos und bleibt es. Wer Danke sagen möchte, spendet für einen guten Zweck seiner Wahl, egal wofür und wie viel. Das Geld geht direkt dorthin, nicht an mich. Wenn du magst, erzähl auf der [Spendenwand](https://github.com/roberthinterberger-art/bertfinity/discussions/1), wofür du gespendet hast. In der App führt „Über Bertfinity“ dorthin, und ab und zu erinnert ein kleiner Hinweis beim Start daran (erstmals nach 30 Tagen, danach höchstens alle drei Monate, abschaltbar mit „Nicht mehr fragen“).

## Datenschutz

Bertfinity sammelt keine Daten: keine Statistik, keine Konten, keine Werbung. Bertfinity liest keine Claude-Anmeldedaten und bietet keine eigene Claude-Anmeldung an. Die Anmeldung läuft allein über Claude Code.

- **Claude Code:** Was du in Bertfinity eingibst, geht über das offizielle Claude Code an Anthropic, unter deinem eigenen Konto. Es gelten die Bedingungen und die Datenschutzerklärung von Anthropic.
- **Codex (freiwillig):** Nur wenn du „Mit Codex weiter“ benutzt, gehen der letzte Teil des Gesprächs, Projektstand, Handbuch, die Marke des Kunden, die Liste deiner Agenten und alles, was Codex öffnet, über das offizielle Codex an OpenAI, unter deinem eigenen Konto. Bertfinity fragt davor einmal und liest keine Codex-Anmeldedaten. Die Übergabe-Dateien liegen im Datenordner und werden nach 30 Tagen gelöscht.
- **Projektstand:** „Stand merken“ legt im Projektordner den versteckten Ordner `.bertfinity` mit `stand.md` an. Wer den Projektordner hat, kann ihn lesen. Darin steht nur Sachliches zum Projekt, mit Datum und deinem Namen (aus macOS). Git lässt den Ordner aus, Spozfinder lädt ihn nicht hoch. Lädst du mit einem anderen Programm auf einen Webserver, nimm ihn bitte selbst heraus.
- **Video-Agent:** Was er bearbeitet (Bilder aus Videos, Tonspuren, Projektdateien), geht wie alles andere über Claude Code an Anthropic. Bei vertraulichem Kundenmaterial vorher mit dem Kunden klären. Gerendert und geschnitten wird auf deinem Mac.
- **Lightroom Classic (nur wenn eingeschaltet):** Was Claude aus dem Katalog liest, geht über Claude Code an Anthropic (USA): Vorschaubilder, Dateinamen und Pfade, Ort und GPS, Kamera-Seriennummer, Titel, Bildunterschriften und Stichwörter (auch Personennamen). Fotos von Kunden oder erkennbaren Personen nur mit deren Einverständnis. In Claude „Help improve Claude“ ausschalten: Adobe erlaubt nicht, dass Daten aus Lightroom zum Training von KI dienen. Die Verbindung zwischen Bertfinity und Lightroom läuft nur auf deinem Mac (Ports 58773/58774, mit Schlüssel in `~/.config/bertfinity-fotobruecke`), ohne Internet.
- **Blender verbinden (nur beim Einrichten und wenn eingeschaltet):** Beim Einrichten lädt Bertfinity den Connector von projects.blender.org und Python-Pakete von pypi.org. Was Claude in der Szene liest oder ansieht, geht über Claude Code an Anthropic (USA).
- **Schnittstelle für Kollegen (nur wenn eingeschaltet):** Wer von dir einen Zugang hat, liest die Teile des Agentur-Wissens, die du angehakt hast: alle Kunden mit Marke und Dateinamen, dazu auf Wunsch Handbuch und Notizen (beides am Anfang aus). Das geht an den Anbieter seines Programms (bei Claude an Anthropic, USA). Zuerst ist sie nur auf deinem Mac erreichbar, im Büronetz erst nach einer Rückfrage und nur in dem Netz, in dem du geöffnet hast. Aufträge und Vorschläge liegen auf deinem Mac.
- **Spendenwand:** Der Hinweis und der Knopf öffnen nur die GitHub-Seite in deinem Browser. Bertfinity selbst schickt dabei nichts ins Internet.
- **Updates:** Einmal am Tag fragt Bertfinity bei GitHub nach einer neuen Version (abschaltbar im App-Menü). Wie bei jedem Abruf einer Webseite sieht GitHub dabei deine IP-Adresse.
- Alles andere (Agenten, Aufgaben, Agentur-Wissen, Kunden, Auftragsmappen, Einstellungen) bleibt auf deinem Mac. Handbuch, Notizen und Marken gehen als Teil der Anweisungen an Claude, also nichts Geheimes hineinschreiben.
- **Gemeinsames Wissen:** Nur wenn du es einschaltest, liegen Kunden, Handbuch, Notizen und/oder eigene Agenten in dem geteilten Ordner, den du wählst. Was darin steht, befolgen Claude und die Agenten auf allen Macs: nur mit Leuten teilen, denen du vertraust. Sie liegen dann bei deinem Cloud-Anbieter oder auf deinem Server und sind für alle sichtbar, mit denen du den Ordner teilst. Bertfinity schreibt dabei nur in diesen Ordner, das Abgleichen übernimmt die App deines Cloud-Anbieters. Bertfinity kennt keine Zugangsdaten.

## Lizenz

Bertfinity ist kostenlos und bleibt es. Jeder darf es nutzen, auch beruflich und in Firmen, und für sich anpassen. Was nicht erlaubt ist: Bertfinity oder eine umgebaute Fassung als eigenes, konkurrierendes Produkt anbieten, verkaufen oder unter anderem Namen verbreiten. Rechtlich gilt ab Version 0.2.20 die [PolyForm Shield License 1.0.0](LICENSE); Versionen bis 0.2.19 bleiben unter MIT. Name, App-Symbol und Figuren sind gesondert geschützt (Figuren: CC BY-NC-ND 4.0). Alles Weitere steht in [LICENSE](LICENSE).

Mitgelieferte Teile anderer Urheber behalten ihre eigene Lizenz, die jeweils im Ordner liegt:

| Teil | Urheber | Lizenz |
|---|---|---|
| Skills better-colors, better-layout, better-typography | Jakub Krehel | MIT |
| Skill council | Affaan Mustafa | MIT |
| Skill frontend-design (unverändert aus [anthropics/skills](https://github.com/anthropics/skills)) | Anthropic | Apache 2.0 |
| three.js (`tools/figures/vendor/three`) | three.js-Autoren | MIT |
| Skill photo-editing-craft ([aipiratesMunich/photo-editing-craft](https://github.com/aipiratesMunich/photo-editing-craft), ohne scripts/, SKILL.md um Bertfinity-Hinweis ergänzt) | photo-editing-craft contributors (Max Anzile) | MIT |
| Skill color-management ([magnus919/agent-skills](https://github.com/magnus919/agent-skills), ohne scripts/, SKILL.md um Bertfinity-Hinweis ergänzt) | Magnus Hedemark | MIT |
| Bertfinity Fotobrücke (`resources/lightroom`): Server und Lightroom-Plugin aus [Automaat/lightroom-mcp](https://github.com/Automaat/lightroom-mcp), Commit dd61abf (0.27.0), gekürzt und mit Sperren im Plugin, umbenannt; Änderungen in `tools/lightroom/lightroom-mcp.patch`, Bau mit `tools/lightroom/build.sh` | Marcin Skalski | MIT |
| Laufzeit-Pakete der Fotobrücke (`resources/lightroom/server/node_modules`): @modelcontextprotocol/server und /core, @opentelemetry/api | Model Context Protocol-Autoren, OpenTelemetry-Autoren | Apache 2.0 |
| … ajv, fast-deep-equal, json-schema-traverse, require-from-string, zod | jeweilige Autoren | MIT |
| … fast-uri, jpeg-js | jeweilige Autoren | BSD-3-Clause |

Das Pixel-Porträt am Ende des Easter Eggs (`src/renderer/spiel/bert.png`) zeigt Robert Hinterberger und gehört ihm.

Nicht mitgeliefert, nur in der Anleitung empfohlen (jeder installiert sie selbst, es gilt die Lizenz der Quelle): Plugin claude-seo, Skill logo-design, die Video-Skills [motion-design-skills](https://github.com/iart-ai/motion-design-skills) von iart.ai (MIT) und [video-director](https://github.com/win4r/video-director) von win4r (MIT) sowie Flue. Bertfinity hat sie nicht geprüft und übernimmt keine Gewähr. Gut zu wissen: Der Skill remotion-video nutzt Remotion, das nur für Einzelpersonen und Firmen bis drei Personen kostenlos ist ([Lizenz](https://www.remotion.dev/license)); einzelne Skripte laden beim ersten Lauf Playwright mit Chromium nach.

Die Skills sind Vorschläge zum Start. Jeder kann sie anpassen, ersetzen oder eigene dazulegen.

Bertfinity ist mit Claude Code entstanden und wird ohne Gewähr bereitgestellt. Es ist ein kostenloses Hobbyprojekt, die Nutzung erfolgt auf eigenes Risiko.

## Marken

Der Blender-Connector (Blender Lab, GPL-3.0-or-later) ist nicht enthalten, Bertfinity lädt ihn erst auf Wunsch. Blender ist eine Marke der Blender Foundation. Claude und Claude Code sind Marken von Anthropic. Bertfinity ist ein unabhängiges Projekt und steht in keiner Verbindung zu Anthropic. Bertfinity startet das offizielle, unveränderte Claude Code des Nutzers. macOS und Finder sind Marken von Apple. Adobe, Premiere Pro, After Effects, Audition, Photoshop, Lightroom (Classic) und Camera Raw sind entweder eingetragene Marken oder Marken von Adobe in den USA und/oder anderen Ländern. Bertfinity nennt sie nur, um zu beschreiben, mit welchen Programmen der Video-Agent und der Bildbearbeiter arbeiten können; es ist nicht mit Adobe verbunden und wird von Adobe nicht unterstützt. Die Bertfinity Fotobrücke ist eine Erweiterung für Adobe® Lightroom® Classic, nicht von Adobe.
