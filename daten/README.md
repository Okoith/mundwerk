# Zutatenliste

`zutaten.csv`: 1000 Zutaten, UTF-8, Trennzeichen Semikolon, sortiert nach Häufigkeit.

| Spalte | Inhalt |
|---|---|
| `name` | Bezeichnung in der App |
| `mehrzahl` | nur, wenn gezählt wird und sie abweicht |
| `synonyme` | andere Namen, getrennt mit `\|` (Porree → Lauch) |
| `abteilung` | Regal für die Einkaufsliste |
| `haeufigkeit` | Treffer in der Auszählung, 0 = dort nicht eindeutig gefunden |

## Herkunft

Ausgezählt wurden die Zutatenzeilen von 12.190 deutschen Rezepten (Datensatz
`SinclairSchneider/deutsche_rezepte` auf Hugging Face). Übernommen sind nur
Häufigkeiten, keine Rezepttexte. Der Datensatz nennt keine Lizenz. Bereinigung,
Synonyme und Abteilungen sind von Hand gesetzt. 285 Zutaten ohne Treffer sind
nach Einschätzung ergänzt, vor allem neuere wie Hafermilch oder Skyr.

## Verwendung

- Autovervollständigung im Editor
- Einkaufsliste: gleiche Zutaten zusammenfassen, nach Abteilung ordnen
- Aufräumen durch Claude: Liste als Hinweis auf wahrscheinlich gemeinte Wörter

**Nie stillschweigend ersetzen.** Im Test führte die reine Ähnlichkeitssuche auch
zu falschen Treffern (Teewurst → Weißwurst). Unsichere Wörter gehören als
Rückfrage auf den Prüfbildschirm. Unbekannte Zutaten bleiben immer erlaubt.

## Whisper-Kurzliste

`whisper-kurzliste.txt` ist für `hotwords` gedacht (169 von höchstens 224 Token).
Die ganze Liste passt dort nicht hinein, faster-whisper schneidet ab.

Vergleich mit künstlicher Stimme, 1000 Wörter in Aufzählungen zu je 20:

| | ohne Kurzliste | mit Kurzliste |
|---|---|---|
| Wörter der Kurzliste falsch | 30 | 14 |
| übrige Wörter falsch | 370 | 392 |

Die hohen Fehlerzahlen liegen zu einem großen Teil an der undeutlichen
Kunststimme und sagen nichts über echte Aufnahmen aus. Verwertbar ist nur der
Vergleich. Die Kurzliste bleibt deshalb abschaltbar, bis sie mit echten
Aufnahmen geprüft ist.
