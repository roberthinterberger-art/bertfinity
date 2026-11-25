---
name: rat
description: Der Rat (Mein Team) – befragt alle sechs Bertfinity-Agenten (Design, Code, SEO, Redaktion, Research, QA) parallel zu einer Frage und fasst ihre Sichtweisen zu einer Empfehlung zusammen. Use when the user asks the council / "Rat fragen" in team mode.
argument-hint: "<Frage>"
---

# Der Rat – Mein Team

Frage: $ARGUMENTS

Wenn keine Frage angegeben ist, nimm die letzte offene Frage aus dem Gespräch. Ist sie unklar, stelle genau eine Rückfrage, bevor du den Rat einberufst.

## Ablauf

1. **Frage schärfen:** Formuliere in einem Satz, was entschieden oder beantwortet werden soll, und sammle nur den nötigen Kontext (relevante Dateien, Ziele, Rahmenbedingungen). Knapp halten.

2. **Alle sechs Agenten gleichzeitig befragen.** Starte in EINER Nachricht sechs Agent-Aufrufe parallel:
   `bertfinity:design`, `bertfinity:code`, `bertfinity:seo`, `bertfinity:redaktion`, `bertfinity:research`, `bertfinity:qa`.
   Jeder bekommt die geschärfte Frage, den knappen Kontext und diesen Auftrag:

   > Du sitzt im Rat des Bertfinity-Teams. Beurteile die Frage ausschließlich aus Sicht deines Fachgebiets. Ändere keine Dateien. Antworte mit: 1. Einschätzung (1–2 Sätze), 2. Wichtigste Punkte aus deiner Sicht (max. 3), 3. Größtes Risiko, 4. Konkrete Empfehlung. Unter 250 Wörtern. Ist die Frage für dein Fachgebiet nicht relevant, sag das in einem Satz.

3. **Zusammenführen.** Unterschlage keinen Widerspruch. Wenn Fachgebiete sich widersprechen, benenne den Zielkonflikt und entscheide begründet.

## Ausgabe

```
## Rat: <kurzer Titel>

**Design:** <1–2 Sätze>
**Code:** <1–2 Sätze>
**SEO:** <1–2 Sätze>
**Redaktion:** <1–2 Sätze>
**Research:** <1–2 Sätze>
**QA:** <1–2 Sätze>

### Ergebnis
- **Einig:** …
- **Größter Widerspruch:** …
- **Empfehlung:** …
- **Nächste Schritte:** 1. … 2. … 3. …
```

Kurz und auf einem Bildschirm lesbar halten. Antworte auf Deutsch.
