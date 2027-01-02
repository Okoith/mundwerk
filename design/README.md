# Design: Kräutergarten

Von Okoith freigegeben am 30.12.2026. Warm, gemütlich, urig wie ein
Familienkochbuch, mit frischem Grün. Bewusst nicht kühl und minimalistisch. Nur
heller Modus.

- `bilder/`: Bildschirmfotos aller Ansichten, **maßgeblich für das Aussehen**
- `pdf/muster-rezept.pdf`: Vorlage für „Als PDF teilen", mit einem erfundenen Rezept
- `illustrationen/`: gezeichnete Gerichte, Stilvorlage und Startbestand
- `mockup.dc.html`: Quelltext des klickbaren Entwurfs, zum Nachschlagen von Maßen,
  Texten und Verhalten

Das Mockup nutzt ein eigenes Prototyp-Format (`<x-dc>`, `<sc-for>`, `support.js`) und
läuft hier nicht im Browser. **Dieses Format nicht übernehmen**, sondern in React
nachbauen.

## Farben

| Token | Wert | Verwendung |
|---|---|---|
| `beige` | `#F4ECDD` | Hintergrund |
| `creme` | `#FFFBF3` | Karten, Navigation, Felder |
| `oliv` | `#4F5A2E` | Hauptfarbe, Kopfbereich, Knöpfe |
| `oliv-dunkel` | `#3E4822` | Text auf hellem Grün |
| `salbei` | `#DDE0BF` | Kategorien, Originalwortlaut, ruhige Flächen |
| `kuerbis` | `#E0832F` | Akzent: Neu, Speichern, Schrittnummern |
| `kuerbis-hell` | `#F3C48F` | Rückfragen |
| `espresso` | `#2B2018` | Text auf Kürbis |
| `braun` | `#3B2F25` | Text |
| `braun-leise` | `#6B5B49` | Nebentext |
| `linie` | `#E9DCC2` | Trennlinien |
| `kante` | `#DCCBAA` | untere Kante der Karten |
| `rot` | `#A03A12` | Fehler, Löschen, Punkt für Neues |

Auf Kürbis steht immer dunkler Text, nie weißer. Weiß wäre schlecht lesbar.

## Schrift

- **Young Serif** für Überschriften, Rezepttitel, Schrittnummern und den Text im
  Kochmodus
- **Nunito** für alles andere, Grundgröße 16 px, nichts unter 13 px

Beide unter der SIL Open Font License, selbst ausliefern statt von Google laden.

## Form

- Karten: Radius 20 bis 22 px, dünne untere Kante statt starkem Schatten
- Knöpfe und Felder: Radius 14 bis 18 px, Kategorien rund
- Zeichen als einfache Linien-Icons, keine Emojis

## Abweichungen vom Mockup

- Beim Einsprechen läuft **kein Text live mit**, siehe `SPEC.md`, Abschnitt 4.
- `12-fortschritt-und-platzhalter.png` ist später dazugekommen und nicht im Mockup.
- „Im Entwurf läuft eine Beispielaufnahme" und „Entwurf mit Beispielrezepten"
  entfallen.
- Rezepte, Namen und Mengen im Mockup sind erfundene Beispiele.
