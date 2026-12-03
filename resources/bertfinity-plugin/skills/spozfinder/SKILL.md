---
name: spozfinder
description: Dateien oder Ordner über Spozfinder auf einen Server (FTP, FTPS, SFTP) hochladen oder in Spozfinder zeigen. Use when the user asks to upload, publish or deploy files to their web server or FTP/SFTP server, or to show a file or folder in Spozfinder.
---

# Spozfinder: hochladen und zeigen

Spozfinder ist der Dateimanager des Nutzers. Dort liegen seine Server-Zugänge, die Passwörter liegen im macOS-Schlüsselbund. Du steuerst Spozfinder über die Adresse `spozfinder://` mit dem Befehl `open`.

## Regeln

- **Nie selbst auf Server zugreifen.** Kein `curl`, `ftp`, `sftp`, `scp`, `rsync` oder `lftp` für Server, die der Nutzer in Spozfinder hat. Frag nie nach Passwörtern und speichere keine.
- **Nur hochladen, was der Nutzer will.** Nimm den fertigen Ausgabe-Ordner (zum Beispiel `dist/`, `build/`, `public/`) oder die genannten Dateien, nie den ganzen Projektordner. `.env`, `.git`, `node_modules` und Schlüssel gehören nicht auf einen Webserver.
- Spozfinder zeigt immer ein Fenster zum Bestätigen: Server, Zielordner und was ersetzt würde. Der Nutzer bestätigt dort selbst. Sag ihm das, und frag danach, ob es geklappt hat. Du siehst das Ergebnis nicht.

## Hochladen

Pfade müssen absolut sein. Mehrere `path=` sind erlaubt. `server=` (Name des Servers in Spozfinder) und `dir=` (Zielordner auf dem Server) sind optional, der Nutzer kann beides im Fenster ändern.

```bash
open "$(python3 -c 'import sys, urllib.parse as u; print("spozfinder://upload?" + u.urlencode([("path", p) for p in sys.argv[1:]], quote_via=u.quote))' /absoluter/pfad/dist)"
```

Mit Server und Zielordner einfach weitere Paare anhängen, zum Beispiel `("server", "Meine Webseite"), ("dir", "/httpdocs")`.

## Zeigen

```bash
open "$(python3 -c 'import sys, urllib.parse as u; print("spozfinder://reveal?" + u.urlencode([("path", sys.argv[1])], quote_via=u.quote))' /absoluter/pfad)"
```

Ein Ordner wird geöffnet, eine Datei wird in ihrem Ordner markiert.

Ist Spozfinder nicht installiert, meldet `open` einen Fehler. Dann sag dem Nutzer, dass das Hochladen Spozfinder braucht.
