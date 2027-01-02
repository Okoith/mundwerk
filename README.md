# Mundwerk

Rezepte-App für die Familie: Du erzählst dein Rezept, Mundwerk schreibt es auf.

**Stand:** Version 2.5.0 (Stufe 1 und 2 vollständig). Rezepte einsprechen, von einer Seite abfotografieren
oder aufschreiben, ansehen, umrechnen, suchen und merken geht, auch aus dem Chat mit Claude. Dazu
gemalte Bilder, eine Einkaufsliste, die auch ohne Netz funktioniert und sich teilen lässt, Rezepte als PDF und ein Kochmodus mit
Timern. Eigene Varianten fehlen noch.

- [SPEC.md](SPEC.md): Funktionen, Datenmodell, Baustufen
- [CLAUDE.md](CLAUDE.md): Regeln für die Arbeit am Code
- [design/](design/README.md): Aussehen, Farben, Bildschirmfotos
- [docs/betrieb.md](docs/betrieb.md): Installation, Update, Backup auf dem Server
- `sprachtest/`: Testseiten für Spracherkennung und Aufnahme im Browser
- `whispertest/`: Messung der Spracherkennung auf dem Server

## Entwickeln

Node.js 26 (siehe `.nvmrc`), dann `npm ci`. In zwei Fenstern:

```bash
npm run dev:server
```

```bash
npm run dev:client
```

Einen Admin für die lokale Datenbank legt `node server/src/admin-cli.ts` an.

| Befehl | Zweck |
|---|---|
| `npm test` | Servertests |
| `npm run typecheck` | Typen prüfen |
| `npm run test:e2e` | Oberfläche in Chromium, vorher einmal `npx playwright install chromium` |
| `docker compose build && sudo scripts/test-container.sh` | Start, Migration, Backup und Zurückspielen mit echten Containern |

<img src="design/bilder/01-start.png" width="240" alt="Startseite"> <img src="design/bilder/02-rezept.png" width="240" alt="Rezeptansicht"> <img src="design/bilder/07-pruefen.png" width="240" alt="Eingesprochenes Rezept prüfen">
