# Rendert Bilder der geöffneten Szene mit der Grafikkarte. Aufruf:
#   Blender -b --factory-startup --disable-autoexec szene.blend --python-exit-code 1 --python rendern.py -- <ordner> <prozent> <samples> <bilder> [minuten]
# <bilder>: "alle" (fertige werden übersprungen) oder "1,50,100" (wird immer neu gerechnet).
# [minuten]: nur bei "alle": nach dieser Zeit kein neues Bild mehr beginnen. Letzte Zeile: FERTIG oder NOCH <Zahl> BILDER.
import os
import sys
import time

import bpy

args = sys.argv[sys.argv.index('--') + 1:]
ordner, prozent, samples, bilder = args[:4]
grenze = float(args[4]) * 60 if len(args) > 4 else None
sc = bpy.context.scene

if sc.render.engine == 'CYCLES':
    prefs = bpy.context.preferences.addons['cycles'].preferences
    try:
        prefs.compute_device_type = 'METAL'
        prefs.get_devices()
        for d in prefs.devices:
            d.use = d.type == 'METAL'
        if any(d.use for d in prefs.devices):
            sc.cycles.device = 'GPU'
    except TypeError:
        print('Keine passende Grafikkarte, rechne mit dem Prozessor')
    sc.cycles.samples = int(samples)
sc.render.resolution_percentage = int(prozent)
if hasattr(sc.render.image_settings, 'media_type'):
    sc.render.image_settings.media_type = 'IMAGE'  # Szene kann auf Video stehen
sc.render.image_settings.file_format = 'PNG'
ordner = os.path.abspath(ordner)
os.makedirs(ordner, exist_ok=True)
datei = lambda f: os.path.join(ordner, f'{f:04d}.png')

alle = bilder == 'alle'
liste = [f for f in range(sc.frame_start, sc.frame_end + 1, sc.frame_step) if not os.path.exists(datei(f))] if alle \
    else [int(f) for f in bilder.split(',')]
start = time.time()
offen = len(liste)
for f in liste:
    if alle and grenze and time.time() - start > grenze:
        break
    t = time.time()
    sc.frame_set(f)
    # Erst unter anderem Namen, dann umbenennen: Ein Abbruch hinterlässt nie ein halbes Bild.
    halb = os.path.join(ordner, f'halb-{os.getpid()}.png')
    sc.render.filepath = halb
    bpy.ops.render.render(write_still=True)
    os.replace(halb, datei(f))
    offen -= 1
    print(f'BILD {f} {time.time() - t:.1f} s', flush=True)
print('FERTIG' if not offen else f'NOCH {offen} BILDER', flush=True)
