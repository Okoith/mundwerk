# CLAUDE.md: Mundwerk

Rezepte-App für eine Familie, rund 10 Personen, fast nur am Handy.

**Lies zuerst `SPEC.md`** (was gebaut wird) und **`design/README.md`** (wie es
aussieht). Diese Datei regelt nur die Arbeitsweise.

## Dieses Repository ist öffentlich

Nie einchecken: Schlüssel, Passwörter, `.env`, Datenbank, Aufnahmen, Fotos, echte
Familienrezepte, Namen von Familienmitgliedern, IP-Adressen oder Ausgaben vom Server.
Beispiel- und Testdaten sind erfunden. Aus dem privaten DCW-Repository wird kein Code
ohne Rückfrage übernommen.

## Harte Regeln

1. **Die KI speichert nie selbst.** Jedes Ergebnis geht erst in den Editor, ein
   Mensch prüft und speichert. Einzige Ausnahme ist der MCP-Server: Darüber darf gespeichert
   werden, nachdem der Mensch das Rezept im Chat gesehen und bestätigt hat.
2. **Die KI erfindet nichts.** Fehlende Mengen bleiben leer, Vermutungen werden als
   Rückfrage gezeigt.
3. **Nur die Einheiten aus der Spec.** Löffel nur als EL und TL, ohne
   Umrechnung. Keine Tassen, nichts Angloamerikanisches.
4. **Der Server prüft alle Rechte.** Zu jeder ändernden Route gehört ein Test, der
   mit einem fremden Konto scheitert.
5. **Keine Geheimnisse im Client.** KI-Aufrufe laufen nur über den Server.
6. **Kein `SpeechRecognition`.** Auf dem iPhone nachweislich defekt, siehe Spec.
7. **Keine Tondatei verlässt den Server**, solange der externe Dienst nicht
   ausdrücklich eingeschaltet ist.
8. **Eine Aufnahme geht nie verloren**, bevor der Entwurf gespeichert oder verworfen
   ist.
9. **DCW läuft auf demselben Server.** Speicher- und CPU-Grenzen der Container nicht
   entfernen, an DCW nichts ändern.

## Arbeitsweise

- **Nur die Stufen, die der Auftrag nennt** (Spec, Abschnitt 7). Nennt er mehrere, kommen
  sie in einen Pull Request, mit eigenen Commits je Teil. Sonst ein Teilschritt pro
  Sitzung. Nicht vorgreifen.
- Zu Beginn sagen, welche Stufe dran ist und was am Ende gehen soll.
- Bei Unklarheiten und bei **[Annahme]** fragen, nicht raten.
- Kleine Commits, eigener Branch, Pull Request. Kein direkter Push auf `main`.
- Jeder Pull Request mit App-Änderung erhöht die Version in `package.json` und
  `package-lock.json` (`npm version --no-git-tag-version 1.3.2`). Vorne steht die
  Baustufe, hinten wird gezählt: 1.3.1, 1.3.2, mit Stufe 1.4 dann 1.4.0.
- Merkt man in der App etwas davon, bekommt „Neu in Mundwerk" im selben Pull Request einen Eintrag
  (Spec, Abschnitt 3). Die Texte im Pull Request zeigen, damit Okoith sie liest.
- Am Ende auflisten: was läuft, was fehlt, was Okoith am Handy testen soll.
- Neue Abhängigkeiten begründen. Drag-and-drop, Icons und Datumsformat gehen ohne.
- Angaben zu fremden APIs in der offiziellen Dokumentation nachschlagen.
- Weicht die Umsetzung von der Spec ab, wird die Spec im selben Pull Request geändert.

## Tests

- Pflicht: Rechte, Mengenumrechnung und Rundung, Zusammenzählen der Einkaufsliste,
  Statusfolge der Entwürfe, Prüfung der KI-Antwort.
- KI und Whisper werden in Tests ersetzt. Kein Test ruft bezahlte Dienste auf.
- Oberfläche bei 390 × 844 und 844 × 390 prüfen.
- Aufnahme, Wake Lock, Timer-Ton und Ziehen mit dem Finger lassen sich nur auf echten
  Geräten beurteilen. Das ausdrücklich zum Testen vorlegen, nie als geprüft melden.

## Stil

- Oberfläche auf Deutsch, per Du, freundlich und knapp. Knöpfe sagen, was passiert.
  Fehlertexte sagen, was man tun kann.
- Texte ohne Gedankenstrich-Konstruktionen.
- Code, Bezeichner und Kommentare auf Englisch. Kommentare erklären das Warum.
- Touch-Flächen mindestens 44 px, Eingabefelder mindestens 16 px Schrift, sonst
  zoomt das iPhone hinein. Text mit Kontrast mindestens 4,5:1.
- Felder für Gerichte, Kategorien und Zutaten heißen nicht „Name", auch nicht in `id`, `name` und
  Platzhalter. Das iPhone hält sie sonst offenbar für ein Kontaktfeld und schlägt den eigenen Namen
  statt Wörtern vor. `autocomplete="off"` hat das nicht verhindert.
- Farben und Schriften nur über die Tokens aus `design/README.md`.
