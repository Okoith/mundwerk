# Betrieb

Für Debian 13, alle Befehle als `root`. Die App liegt in `/opt/mundwerk`, ihre Daten in
`/opt/mundwerk/data`, die Backups in `/var/backups/mundwerk`.

nginx, Zertifikat und Hinweisseite sind fertig und werden hier nicht angefasst. Nichts in
dieser Anleitung ändert etwas an DCW.

## Erstinstallation

Voraussetzungen prüfen. Docker muss mindestens Version 25 sein, und Port 3001 muss frei
sein, der letzte Befehl zeigt dann nichts an:

```bash
docker --version && docker compose version && git --version
```

```bash
ss -ltnp | grep ':3001 '
```

App holen:

```bash
git clone https://github.com/Okoith/mundwerk.git /opt/mundwerk
```

Datenordner anlegen. Er gehört dem Benutzer mit der uid 1000, unter dem die App im
Container läuft:

```bash
install -d -o 1000 -g 1000 -m 700 /opt/mundwerk/data
```

Bauen und starten. `MUNDWERK_COMMIT` erscheint in der App unter „Mein Konto" hinter der
Versionsnummer. Fehlt es, steht dort nur die Nummer. Das Bauen belastet den Server kurz, also nicht gerade dann, wenn auf
DCW viel los ist:

```bash
cd /opt/mundwerk && MUNDWERK_COMMIT=$(git rev-parse --short=7 HEAD) docker compose build
```

```bash
cd /opt/mundwerk && docker compose up -d --wait
```

Prüfen, zuerst direkt, dann über nginx. Beide Male muss `{"status":"ok"}` kommen:

```bash
curl -s http://127.0.0.1:3001/api/health
```

```bash
curl -s https://mundwerk.okoith.de/api/health
```

Prüfen, ob nginx eigene Sicherheitsregeln ergänzt. Es soll genau eine Zeile erscheinen.
Bei zweien gelten beide zugleich, dann die aus nginx entfernen:

```bash
curl -sI https://mundwerk.okoith.de/ | grep -i content-security-policy
```

Danach den ersten Admin anlegen, siehe nächster Abschnitt.

Nächtliches Backup um 3:40 Uhr einschalten:

```bash
cp /opt/mundwerk/scripts/systemd/mundwerk-backup.* /etc/systemd/system/ && systemctl daemon-reload && systemctl enable --now mundwerk-backup.timer
```

Einmal sofort auslösen und das Ergebnis ansehen:

```bash
systemctl start mundwerk-backup.service && journalctl -u mundwerk-backup.service -n 5 --no-pager && ls /var/backups/mundwerk
```

Eine `.env` ist nur nötig, wenn Zielordner oder Aufbewahrung der Backups anders sein
sollen. Die Vorlage ist `.env.example`.

## Ersten Admin anlegen

Die App startet auch ohne Admin und zeigt dann nur die Login-Seite. Bei laufender App:

```bash
cd /opt/mundwerk && docker compose exec app node server/src/admin-cli.ts
```

Das Skript fragt nach dem Namen und zeigt ein Startpasswort, genau einmal. Damit unter
`https://mundwerk.okoith.de` anmelden und ein eigenes Passwort festlegen. Alle weiteren
Konten legst du in der App an: runder Knopf oben rechts, „Verwaltung", „Benutzer".

**Admin ausgesperrt?** Derselbe Befehl mit dem Namen des vorhandenen Admins gibt ihm ein
neues Startpasswort, beendet seine Anmeldungen und hebt eine Sperre auf. Rezepte und
andere Konten bleiben unverändert.

Gibt es schon einen Admin, legt das Skript keinen weiteren an. Bei einem unbekannten Namen
nennt es die vorhandenen und ändert nichts.

## Automatische Aktualisierung

Alle drei Minuten fragt der Server bei GitHub nach, ob es auf `main` etwas Neues gibt.
GitHub hat dabei keinen Zugang zum Server. Ablauf nach einem Merge:

1. Warten, bis die Prüfungen auf GitHub für diesen Stand grün sind
2. Backup
3. Holen, bauen, neu starten
4. Startet die neue Version nicht, läuft die alte weiter

Einschalten:

```bash
cp /opt/mundwerk/scripts/systemd/mundwerk-deploy.* /etc/systemd/system/ && systemctl daemon-reload && systemctl enable --now mundwerk-deploy.timer
```

Nachsehen, was zuletzt passiert ist:

```bash
journalctl -u mundwerk-deploy.service -n 20 --no-pager
```

Sofort nachfragen, statt zu warten:

```bash
/opt/mundwerk/scripts/deploy.sh
```

Ein gescheiterter Stand wird nicht noch einmal versucht, erst der nächste Merge. Trotzdem
wiederholen:

```bash
/opt/mundwerk/scripts/deploy.sh --nochmal
```

Pausieren, zum Beispiel vor dem Zurückspielen eines Backups. Weiter geht es mit `start`
statt `stop`, nach einem Neustart des Servers von selbst:

```bash
systemctl stop mundwerk-deploy.timer
```

Hat die neue Version schon die Datenbank geändert und startet dann nicht, startet auch die
alte nicht mehr. Dann das Backup von direkt vor dem Update zurückspielen, siehe unten.

**Alles, was in `main` landet, läuft kurz darauf auf dem Server.** Das GitHub-Konto braucht
deshalb eine Anmeldung in zwei Schritten.

## Update von Hand

Nur nötig, wenn die automatische Aktualisierung aus ist. Erst sichern, dann den neuen Stand holen, bauen und starten:

```bash
/opt/mundwerk/scripts/backup.sh
```

```bash
cd /opt/mundwerk && git rev-parse --short HEAD && git pull --ff-only
```

Die angezeigte Nummer ist der bisherige Stand. Notiere sie, falls du zurück musst.

```bash
cd /opt/mundwerk && MUNDWERK_COMMIT=$(git rev-parse --short=7 HEAD) docker compose build && docker compose up -d --wait
```

Bis zum Neustart läuft die alte Version weiter. Datenbankänderungen macht die App beim
Start selbst. Auf den Handys erscheint auf der Startseite „Neue Version da". Wer nicht auf
„Jetzt laden" tippt, bekommt sie, sobald die App einmal ganz geschlossen und wieder geöffnet
wurde. Welche Version ein Handy benutzt, steht dort unten in „Mein Konto".

### Zurück zur alten Version

`NUMMER` ist der notierte Stand:

```bash
cd /opt/mundwerk && git checkout NUMMER && MUNDWERK_COMMIT=$(git rev-parse --short=7 HEAD) docker compose build && docker compose up -d --wait
```

Steht im Protokoll `Database is newer than this app version`, hat das Update die Datenbank
geändert. Dann zusätzlich das Backup von vor dem Update zurückspielen, siehe unten.

Solange ein alter Stand ausgecheckt ist, pausiert die automatische Aktualisierung. Danach
wieder auf den Hauptzweig wechseln:

```bash
cd /opt/mundwerk && git checkout main
```

## Claude im Chat (MCP)

Jeder verbindet Claude selbst, in der App unter „Mein Konto“, „Mit Claude verbinden“. Auf dem Server
ist nichts einzurichten, auch nginx braucht keine Änderung, solange es alles an die App weitergibt.
Nach dem ersten Update auf 1.5.2 einmal prüfen. Es muss `401 application/json` und dann
`404 application/json` kommen. Steht dort `text/html`, antwortet nginx oder die Seite der App, und
Claude verbindet sich nicht:

```bash
curl -s -o /dev/null -w '%{http_code} %{content_type}\n' -X POST https://mundwerk.okoith.de/mcp
```

```bash
curl -s -o /dev/null -w '%{http_code} %{content_type}\n' https://mundwerk.okoith.de/.well-known/oauth-protected-resource
```

- **Schlüssel verloren oder in falschen Händen:** in der App widerrufen und einen neuen erzeugen. Ein
  neues Startpasswort widerruft alle Schlüssel des Kontos. Sperren hält sie nur an.
- **Fotos aus dem Chat** lädt Claude aus seiner Arbeitsumgebung hoch. Dafür muss dort Netzzugang zu
  `mundwerk.okoith.de` erlaubt sein (bei Claude unter „Settings“, „Capabilities“, siehe
  https://support.claude.com/en/articles/12111783). Ohne geht es über den Link zum Editor, den Claude
  dann nennt.
- Adressen unter `/mcp-upload/` stehen im Zugriffsprotokoll von nginx. Sie gelten einmal und höchstens
  10 Minuten, danach sind sie wertlos. Schlüssel protokolliert die App nie.

## Backup

Gesichert werden Datenbank und Bilder. Es klappt mit laufender und mit gestoppter App,
nur Docker muss laufen und das Image muss gebaut sein. Backups, die älter als 14 Tage
sind, löscht das Skript erst, wenn das neue fertig und geprüft ist.

Von Hand auslösen:

```bash
/opt/mundwerk/scripts/backup.sh
```

Nachsehen, wann das nächste läuft und ob das letzte geklappt hat:

```bash
systemctl list-timers mundwerk-backup.timer
```

```bash
systemctl status mundwerk-backup.service --no-pager
```

Schlägt ein Backup fehl, meldet sich niemand von selbst. Schau gelegentlich nach.

**Die Backups liegen auf demselben Server.** Gegen einen Ausfall des Servers hilft nur
eine Kopie woanders. Das ist in `SPEC.md`, Abschnitt 9, noch offen.

Fotos liegen in `/opt/mundwerk/data/images`, je Foto zwei Dateien. In
`/opt/mundwerk/data/uploads` liegt nur, was gerade hochgeladen wird. Der Ordner wird bei jedem
Start geleert und nicht gesichert. Fotos, die 30 Tage lang kein Rezept nutzt, löscht die App.
Alle Backups zusammen brauchen den Platz für ein Foto nur einmal. Wie viel es insgesamt ist:

```bash
du -sh /opt/mundwerk/data/images /var/backups/mundwerk
```

Gelöschte Rezepte verschwinden nach 30 Tagen von selbst aus der Datenbank. In den Backups
stehen sie noch, bis auch das letzte Backup mit ihnen gelöscht ist.

## Zurückspielen

Vorhandene Backups zeigen. Die Zeiten sind in UTC, also im Winter eine und im Sommer zwei
Stunden früher als hier:

```bash
/opt/mundwerk/scripts/restore.sh
```

Eins davon zurückspielen, `NAME` ist zum Beispiel `2026-12-30T02-40-00Z`:

```bash
/opt/mundwerk/scripts/restore.sh NAME
```

Das Skript prüft das Backup, fragt nach, hält die App an, tauscht die Daten und startet
sie wieder. Der bisherige Stand geht nicht verloren, er liegt danach in
`/opt/mundwerk/data/vor-restore-…`. Diesen Ordner löschst du selbst, wenn alles stimmt.

Konten, Passwörter und Sperren sind danach ebenfalls auf dem Stand des Backups. Wer seitdem
gesperrt wurde, ist wieder frei. Auch seitdem widerrufene Schlüssel für Claude gelten wieder,
also in der App nachsehen und noch einmal widerrufen.

## Wenn etwas nicht geht

Zustand und Protokoll ansehen:

```bash
cd /opt/mundwerk && docker compose ps && docker compose logs --tail 50
```

| Anzeichen | Ursache und Abhilfe |
|---|---|
| Hinweisseite mit Status 503 | Die App antwortet nicht. Protokoll ansehen, dann `docker compose up -d --wait`. |
| `bind source path does not exist` | Der Datenordner fehlt, siehe Erstinstallation. |
| `SQLITE_CANTOPEN` oder `EACCES` | Der Datenordner gehört dem falschen Benutzer: `chown -R 1000:1000 /opt/mundwerk/data` |
| „Dieses Foto lässt sich nicht lesen" | Datei beschädigt, oder über 50 Megapixel und kein gewöhnliches JPEG. Anderes Foto nehmen. |
| Fotos laden nicht hoch, alles andere geht | Platz auf der Festplatte prüfen mit `df -h /opt/mundwerk`. Das Foto bleibt solange auf dem Handy. |
| „Gerade keine Verbindung" in der App | Handy ohne Internet oder App gestoppt. Die Oberfläche selbst ist auf dem Handy gespeichert. |
| Claude meldet, dass die Verbindung nicht klappt | Schlüssel in „Mein Konto“ prüfen, dann die beiden Befehle unter „Claude im Chat (MCP)“. Bei Claude lässt sich ein Schlüssel nicht ändern, den Connector dort entfernen und neu anlegen. |
| „Diese Anfrage kam nicht aus Mundwerk" beim Anmelden | Die Adresse passt nicht zu `PUBLIC_ORIGIN` in `docker-compose.yml`. |

App anhalten und wieder starten:

```bash
cd /opt/mundwerk && docker compose stop
```

```bash
cd /opt/mundwerk && docker compose up -d --wait
```
