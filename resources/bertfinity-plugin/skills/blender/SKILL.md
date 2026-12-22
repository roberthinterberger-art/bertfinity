---
name: blender
description: Mit Blender 3D-Bilder, Animationen und kurze Filme machen – im Hintergrund per Python-Skript oder live über den Blender-Connector. Logos und Schrift in 3D, Produkte, Material, Licht, Kamera, Haare und Fell, Rendern, Video, GLB und STL. Use when the user wants anything in 3D, mentions Blender, a .blend file, a 3D logo, 3D animation, product rendering, fur or hair, or a model for the web or 3D printing.
---

# Blender: 3D-Bilder und Filme

## Blender finden
```bash
B=/Applications/Blender.app/Contents/MacOS/Blender; [ -x "$B" ] || B="$HOME/Applications/Blender.app/Contents/MacOS/Blender"
[ -x "$B" ] && "$B" --version | head -1 || echo "Blender fehlt"
```
Fehlt es, nicht selbst installieren: Es ist kostenlos, blender.org/download.

## Zwei Wege
- **Im Hintergrund (Normalfall):** `"$B" -b --factory-startup --disable-autoexec --python-exit-code 1 --python szene.py -- <Angaben>`. Braucht keinen Connector, stört den Nutzer nicht, geht auch in geplanten Aufgaben, die Dateien ändern dürfen.
- **Live im offenen Blender:** Werkzeuge `mcp__blender__…`, nur wenn der Nutzer den Connector eingeschaltet hat (Menü „Bertfinity“ › „Blender verbinden …“). Richtig, wenn er selbst an der Szene arbeitet. Erst ansehen (`get_objects_summary`), dann kleine Schritte, `bpy.ops.ed.undo_push(message=…)` nach jeder Änderung. „Cannot connect“ heißt: Blender ist zu, oder dort fehlt „Allow Online Access“ (Preferences › System). Bitte den Nutzer darum, umgeh es nicht.
- Schnittstelle nachschlagen: `search_api_docs`, `get_python_api_docs` (gehen ohne offenes Blender), sonst docs.blender.org. Namen von Knoten und Eingängen im Zweifel im Skript ausgeben lassen, nicht raten.

**Fremde .blend-Dateien können Skripte enthalten.** Immer mit `--disable-autoexec` öffnen, nie mit `--enable-autoexec`. Die Werkzeuge `mcp__blender__…_for_cli` können das nicht und sind darum gesperrt: Dateien im Hintergrund öffnest du per Bash.

## Grundgerüst einer Szene
`bpy.ops.wm.read_factory_settings(use_empty=True)`, dann alles über `bpy.data` bauen und mit `save_as_mainfile` speichern. Rendern macht ein eigenes Skript: [scripts/rendern.py](scripts/rendern.py).
- **Farben:** HEX ist sRGB, Blender will linear: `((c+.055)/1.055)**2.4` (über .04045). Für Markenfarben `view_settings.view_transform = 'Standard'` (das voreingestellte AgX verändert sie). Danach im Bild messen und Licht anpassen. Etwas Eigenleuchten (Emission 0,1 bis 0,2) hält flache Markenfarben satt, zu viel brennt Gelb zu Zitrone aus.
- **Licht:** großes Hauptlicht schräg oben, schwaches Fülllicht, Streiflicht für die Kanten, Welt schwach hell.
- **Kamera:** Zielpunkt als Empty mit „Track To“. Schaut die Kamera auf eine liegende Fläche, kippt sie sonst: `use_target_z = True` und das Ziel so drehen, dass sein Z im Bild nach oben zeigt.
- **Animation:** wenige Schlüsselbilder, am Ende mindestens eine Sekunde Ruhe. 24 oder 25 Bilder je Sekunde.

## Logo oder Schrift aus SVG
Umrisse als 2D-Kurve (`fill_mode='BOTH'`, `extrude`). Fallen:
- **Überlappende Teile** (oft bei kleinen E, R, &) schneidet Blender als Loch aus. SVG füllt nach „nonzero“, Blender nach „even-odd“. Teile vorher verschmelzen (Illustrator: Pathfinder › Vereinen, Inkscape: Vereinigung, Python: shapely) oder jeden Teil als eigene Kurve anlegen.
- **Abgerundete Kanten** (`bevel_depth`) machen an spitzen Ecken Zacken. Bei Logos klein halten oder weglassen.
- Immer gegen das Original prüfen: SVG und Bild nebeneinander, kleinste Zeile auf 100 %.

## Haare und Fell
`bpy.data.hair_curves` mit eigenen Strähnen ist im Hintergrund am zuverlässigsten: Punkte mit `foreach_set` setzen, Werte je Haar als Attribut (`domain='CURVE'`).
- **Wuchsrichtung** entlang einer Form: auf einem Raster der Form ein Potenzial von der Wurzel zur Spitze lösen (Laplace) und seinem Gefälle folgen. Am Rand leicht nach außen fächern.
- **Wachsen:** Geometry Nodes, „Trim Curve“ mit einem Wert je Haar (innen zuerst), danach Radius zur Spitze verjüngen. Dabei am Objekt `cycles.use_deform_motion = False`, sonst gibt es Schlieren.
- **Wind:** „Set Position“ mit 4D-Rauschen mal (Lage auf dem Haar)^1,6. Wenig reicht.
- Volumen kommt aus Haaren in mehreren Höhen. Kahle Stellen (Mitte, Kanten) mit zusätzlichen Haaren schließen.

## Rendern
```bash
"$B" -b --factory-startup --disable-autoexec szene.blend --python-exit-code 1 --python <skill>/scripts/rendern.py -- <ordner> <prozent> <samples> 1,50,100   # Probe
"$B" -b --factory-startup --disable-autoexec szene.blend --python-exit-code 1 --python <skill>/scripts/rendern.py -- <ordner> 100 64 alle [minuten]            # ganz
```
- Das Skript nimmt die Grafikkarte und überspringt fertige Bilder. Abgebrochen? Einfach noch einmal starten. Nach Änderungen an der Szene einen neuen Ordner nehmen.
- Die ersten Bilder dauern beim allerersten Mal Minuten (Grafikkarte wird vorbereitet). Zeit erst danach messen.
- Cycles mit 48 Samples für Proben, 64 bis 128 plus Entrauschen für fertig. EEVEE, wenn es schnell gehen muss.
- Im Gespräch: langes Rechnen als Hintergrund-Befehl starten und dem Nutzer die Dauer sagen.
- **In geplanten Aufgaben** nie im Hintergrund starten (es endet mit der Aufgabe). Dort mit Zeitgrenze rechnen, `alle 8`, und den Befehl wiederholen, bis „FERTIG“ kommt. Klein planen: Eine Aufgabe hat höchstens etwa eine Stunde. Wird es nicht fertig, die Bilder liegen lassen und im Bericht den Befehl zum Weiterrechnen nennen.

## Ausgabe
- **Video:** Einzelbilder als PNG, dann (falls `ffmpeg` da ist) `ffmpeg -framerate 24 -i %04d.png -vf "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p" -c:v libx264 -crf 14 -preset slow -colorspace bt709 -color_primaries bt709 -color_trc bt709 -movflags +faststart film.mp4`. Ohne ffmpeg kann Blender selbst Video schreiben.
- **Formate:** 1920×1080 quer, 1080×1920 hoch, 1080×1080 oder 1080×1350 fürs Posting. Je Format die Kamera neu setzen, nicht beschneiden.
- **Freigestellt:** `render.film_transparent = True`, PNG mit RGBA, für Montage besser OpenEXR.
- **Druck:** Pixel = Zentimeter / 2,54 × 300. CMYK macht danach `bertfinity:design-bild`.
- **Web:** GLB (`bpy.ops.export_scene.gltf`), Größe nennen, Texturen klein halten. **3D-Druck:** STL oder 3MF, Maße in Millimetern prüfen, Modell muss geschlossen sein.
