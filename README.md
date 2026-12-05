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
| Eingabefeld | Schreiben in einem Textfeld statt in der Terminal-Zeile, Vorschläge mit → oder Tab |
| Ausgabefeld | Claudes Gespräch lesbar dargestellt; das Terminal kommt bei Rückfragen und Freigaben nach vorn |
| Agenten-Leiste | Schilder mit Figuren (3D oder Pixel) pro Agent, zeigen „arbeitet“ und „wartet“ |
| Eigene Agenten | Anlegen, bearbeiten, ausblenden; daraus entsteht der Rat „Mein Team“ |
| Rat | Mehrere Agenten beraten eine Frage und fassen eine Empfehlung zusammen |
| Spozfinder | Projekt und Dateien in Spozfinder zeigen, über Spozfinder auf einen Server hochladen (immer mit Rückfrage dort), Dateinamen im Ausgabefeld anklickbar, Claude darf auf freigegebenen Servern lesen (jedes Mal Touch ID) |
| Geplante Aufgaben | Regelmäßig oder einmalig, laufen über launchd im Hintergrund, Berichte im Postfach |
| Memory speichern | Claude hält den Stand fest; der Ordner bekommt das orange Finder-Etikett |
| Updates | Sucht einmal am Tag auf GitHub nach einer neuen Version, lädt sie auf Wunsch, prüft die Signatur und startet neu (abschaltbar im App-Menü) |
| Browser / Claude Desktop | Chrome mit „Claude in Chrome“ öffnen, Gespräch an Claude Desktop übergeben |

Für Agenten und Entwickler: siehe [AGENTS.md](AGENTS.md).

## Lizenz

Bertfinity steht unter der [MIT-Lizenz](LICENSE).

Mitgelieferte Teile anderer Urheber behalten ihre eigene Lizenz, die jeweils im Ordner liegt:

| Teil | Urheber | Lizenz |
|---|---|---|
| Skills better-colors, better-layout, better-typography | Jakub Krehel | MIT |
| Skill council | Affaan Mustafa | MIT |
| Skill frontend-design | Anthropic | Apache 2.0 |
| three.js (`tools/figures/vendor/three`) | three.js-Autoren | MIT |

Die Skills sind Vorschläge zum Start. Jeder kann sie anpassen, ersetzen oder eigene dazulegen.

Bertfinity ist mit Claude Code entstanden und wird ohne Gewähr bereitgestellt.
