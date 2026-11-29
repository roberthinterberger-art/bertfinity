---
name: rat-allgemein
description: Der Rat (Allgemein) – Entscheidungsrat mit vier Stimmen (Architekt, Skeptiker, Pragmatiker, Kritiker) nach dem council-Skill. Use when the user asks the council / "Rat fragen" in general mode.
argument-hint: "<Frage>"
---

# Der Rat – Allgemein

Frage: $ARGUMENTS

Folge dem Ablauf des Skills `bertfinity:council` (lade ihn mit dem Skill-Tool, falls er verfügbar ist). Er beschreibt: echte Frage herausarbeiten, nur nötigen Kontext sammeln, zuerst die eigene Architekten-Position festhalten, dann drei unabhängige Stimmen parallel befragen und mit Schutz gegen Voreingenommenheit zusammenführen.

Für die drei Stimmen verwende diese Agenten, in EINER Nachricht parallel gestartet, jeweils nur mit Frage und knappem Kontext (nicht dem ganzen Gesprächsverlauf):
- `bertfinity:rat-skeptiker`
- `bertfinity:rat-pragmatiker`
- `bertfinity:rat-kritiker`

Ist der Skill `bertfinity:council` nicht verfügbar, gilt: Architekten-Position zuerst festhalten, dann die drei Stimmen befragen, dann zusammenführen.

Ausgabe auf Deutsch in dieser Form:

```
## Rat: <kurzer Titel>

**Architekt:** <Position> – <ein Satz warum>
**Skeptiker:** …
**Pragmatiker:** …
**Kritiker:** …

### Urteil
- **Einig:** …
- **Stärkster Widerspruch:** …
- **Prämissen-Check:** Hat der Skeptiker die Frage selbst in Frage gestellt?
- **Empfehlung:** …
```
