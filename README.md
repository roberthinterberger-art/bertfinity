# Bertfinity

Terminal-Arbeitsumgebung rund um Claude Code für macOS, mit Agenten-Team, Skills und Rat. Electron-App, Apple Silicon (M1 oder neuer), macOS 13+.

Bertfinity startet Claude Code in Tabs mit echtem Terminal und legt eine freundlichere Oberfläche darüber: ein Eingabefeld, ein lesbares Ausgabefeld wie in der Claude-App, eine Agenten-Leiste mit Figuren, die zeigen, wer gerade arbeitet, und geplante Aufgaben, die Agenten regelmäßig im Hintergrund erledigen.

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
| Rat | Mehrere Agenten beraten eine Frage und fassen eine Empfehlung zusammen |
| Agentur-Wissen | Handbuch für alle und Notizen je Agent; Claude und jeder Agent bekommen sie beim Start, Claude trägt ein, was das Team aus Aufträgen und deinen Rückmeldungen lernt. Lesen und ändern über das Buch-Symbol oben |
| Kunden | Ein Kunde ist eine Marke: CD-Manual, Logos und Beispiele ablegen, Claude fasst daraus Farben, Schriften und Logo-Regeln zusammen. Je Tab wählbar, für wen gearbeitet wird; Claude und die Agenten halten sich dann an die Marke. Bertfinity merkt sich den Kunden je Projektordner |
| Wissen mit Kollegen teilen | Freiwillig: Kunden, Handbuch und Notizen in einen geteilten Ordner legen (OneDrive, Dropbox, Google Drive, iCloud Drive, Nextcloud, Synology, Netzlaufwerk oder eigener Server, alles was am Mac als Ordner erscheint). Einstellung „Nur lesen“ je Mac, Leserechte des Ordners werden erkannt, Konfliktkopien gemeldet. Ohne Einstellung bleibt alles auf dem eigenen Mac |
| Auftrag geben | Claude plant als Projektleiter einen größeren Auftrag, führt eine Auftragsmappe, verteilt die Schritte an die Agenten, lässt QA prüfen und fragt vor dem Veröffentlichen, Hochladen oder Verschicken |
| Spozfinder | Projekt und Dateien in Spozfinder zeigen, über Spozfinder auf einen Server hochladen (immer mit Rückfrage dort), Dateinamen im Ausgabefeld anklickbar, Claude darf auf freigegebenen Servern lesen (jedes Mal Touch ID) |
| Spozfont | Claude kann deine Schriften abfragen (vorhanden, aktiv, was ein Dokument braucht) und sie aktivieren – nur nach deiner Bestätigung in Spozfont (ab Spozfont 1.2) |
| Geplante Aufgaben | Regelmäßig oder einmalig, laufen über launchd im Hintergrund, Berichte im Postfach, laufender Durchgang lässt sich stoppen. Mit Claude auch als Auftrag: Mappe, Haltepunkte mit OK im Postfach, Lehren als Vorschlag |
| Memory speichern | Claude hält den Stand fest: privat in seinem Memory und den Projektstand zusätzlich in `<Projekt>/.bertfinity/stand.md` (für alle, die den Ordner haben, z. B. in der Cloud; bekommt Claude beim Start automatisch). Der Ordner bekommt das orange Finder-Etikett |
| Updates | Sucht einmal am Tag auf GitHub nach einer neuen Version, lädt sie auf Wunsch, prüft die Signatur und startet neu (abschaltbar im App-Menü) |
| Hilfe | Hilfe-Zentrale (⌘? oder Fragezeichen oben) mit Themen, Suche und kleinen Szenen mit den Pixel-Figuren, „Zeig's mir“ zeigt die Stelle in der App; beim ersten Start ein kurzer Rundgang |
| Browser / Claude Desktop | Chrome mit „Claude in Chrome“ öffnen, Gespräch an Claude Desktop übergeben |

Für Agenten und Entwickler: siehe [AGENTS.md](AGENTS.md).

**Geplante Aufgaben und dein Claude-Konto:** Geplante Aufgaben starten Claude Code im Hintergrund mit deiner eigenen Anmeldung. Sie verbrauchen dein Claude-Kontingent und unterliegen den Bedingungen deines Anthropic-Kontos. Für viele oder sehr häufige Aufgaben ist eine Anmeldung mit API-Schlüssel besser geeignet als ein Abo.

## Spendenwand

Bertfinity ist kostenlos und bleibt es. Wer Danke sagen möchte, spendet für einen guten Zweck seiner Wahl, egal wofür und wie viel. Das Geld geht direkt dorthin, nicht an mich. Wenn du magst, erzähl auf der [Spendenwand](https://github.com/roberthinterberger-art/bertfinity/discussions/1), wofür du gespendet hast. In der App führt „Über Bertfinity“ dorthin, und ab und zu erinnert ein kleiner Hinweis beim Start daran (erstmals nach 30 Tagen, danach höchstens alle drei Monate, abschaltbar mit „Nicht mehr fragen“).

## Datenschutz

Bertfinity sammelt keine Daten: keine Statistik, keine Konten, keine Werbung. Bertfinity liest keine Claude-Anmeldedaten und bietet keine eigene Claude-Anmeldung an. Die Anmeldung läuft allein über Claude Code.

- **Claude Code:** Was du in Bertfinity eingibst, geht über das offizielle Claude Code an Anthropic, unter deinem eigenen Konto. Es gelten die Bedingungen und die Datenschutzerklärung von Anthropic.
- **Projektstand:** „Memory speichern“ legt im Projektordner den versteckten Ordner `.bertfinity` mit `stand.md` an. Wer den Projektordner hat, kann ihn lesen. Darin steht nur Sachliches zum Projekt, mit Datum und deinem Namen (aus macOS). Git lässt den Ordner aus, Spozfinder lädt ihn nicht hoch. Lädst du mit einem anderen Programm auf einen Webserver, nimm ihn bitte selbst heraus.
- **Spendenwand:** Der Hinweis und der Knopf öffnen nur die GitHub-Seite in deinem Browser. Bertfinity selbst schickt dabei nichts ins Internet.
- **Updates:** Einmal am Tag fragt Bertfinity bei GitHub nach einer neuen Version (abschaltbar im App-Menü). Wie bei jedem Abruf einer Webseite sieht GitHub dabei deine IP-Adresse.
- Alles andere (Agenten, Aufgaben, Agentur-Wissen, Kunden, Auftragsmappen, Einstellungen) bleibt auf deinem Mac. Handbuch, Notizen und Marken gehen als Teil der Anweisungen an Claude, also nichts Geheimes hineinschreiben.
- **Gemeinsames Wissen:** Nur wenn du es einschaltest, liegen Kunden, Handbuch und/oder Notizen in dem geteilten Ordner, den du wählst. Sie liegen dann bei deinem Cloud-Anbieter oder auf deinem Server und sind für alle sichtbar, mit denen du den Ordner teilst. Bertfinity schreibt dabei nur in diesen Ordner, das Abgleichen übernimmt die App deines Cloud-Anbieters. Bertfinity kennt keine Zugangsdaten.

## Lizenz

Bertfinity steht unter der [MIT-Lizenz](LICENSE).

Mitgelieferte Teile anderer Urheber behalten ihre eigene Lizenz, die jeweils im Ordner liegt:

| Teil | Urheber | Lizenz |
|---|---|---|
| Skills better-colors, better-layout, better-typography | Jakub Krehel | MIT |
| Skill council | Affaan Mustafa | MIT |
| Skill frontend-design (unverändert aus [anthropics/skills](https://github.com/anthropics/skills)) | Anthropic | Apache 2.0 |
| three.js (`tools/figures/vendor/three`) | three.js-Autoren | MIT |

Das Pixel-Porträt am Ende des Easter Eggs (`src/renderer/spiel/bert.png`) zeigt Robert Hinterberger und gehört ihm.

Die Skills sind Vorschläge zum Start. Jeder kann sie anpassen, ersetzen oder eigene dazulegen.

Bertfinity ist mit Claude Code entstanden und wird ohne Gewähr bereitgestellt. Es ist ein kostenloses Hobbyprojekt, die Nutzung erfolgt auf eigenes Risiko.

## Marken

Claude und Claude Code sind Marken von Anthropic. Bertfinity ist ein unabhängiges Projekt und steht in keiner Verbindung zu Anthropic. Bertfinity startet das offizielle, unveränderte Claude Code des Nutzers. macOS und Finder sind Marken von Apple.
