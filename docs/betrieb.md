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

In der `.env` stehen die Schlüssel und die Einstellungen der Backups, siehe „Schlüssel für Claude
und ElevenLabs". Die Vorlage ist `.env.example`. Nur root darf sie lesen:

```bash
chmod 600 /opt/mundwerk/.env
```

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

## Schlüssel für Claude und ElevenLabs

Beide stehen in `/opt/mundwerk/.env`, je eine Zeile, ohne Anführungszeichen:

- `ANTHROPIC_API_KEY`: Claude macht aus Erzähltem und Fotografiertem ein Rezept und räumt im Editor auf. Fehlt er,
  läuft die App normal, Aufnahmen kommen dann als reiner Text in den Editor.
- `ANTHROPIC_MODEL`: nur nötig, wenn es nicht `claude-sonnet-5-6` sein soll.
- `ELEVENLABS_API_KEY`: nur nötig, wenn in der Verwaltung ElevenLabs statt Whisper gewählt werden soll.

Nach einer Änderung die App neu starten. Es dauert ein paar Sekunden:

```bash
cd /opt/mundwerk && docker compose up -d --no-build --wait app
```

Ob Schlüssel und Modell stimmen, zeigt eine **echte Probe** mit drei erfundenen Texten. Sie kostet
Geld, zeigt Ergebnis, Token, Kosten und Dauer und speichert kein Rezept. Die Kosten zählen unter
„Verwaltung", „KI-Verbrauch" zum Monat. Jede Zeile mit ✗ ist eine Erwartung, die nicht erfüllt wurde:

```bash
cd /opt/mundwerk && docker compose exec app node server/src/probe.ts
```

Vor dem Einschalten der **gemalten Bilder** eine eigene Probe: Claude stellt die zehn Gerichte aus
`design/illustrationen/probelauf/` zusammen. Das sind zehn Aufrufe. Token, Kosten und Dauer stehen
hinter jedem Gericht und am Ende zusammen. Rezepte ändern sich nicht:

```bash
cd /opt/mundwerk && docker compose exec app node server/src/probe-pictures.ts
```

Danach liegen auf dem Server in `/opt/mundwerk/data/` die Übersicht `bilder-probe.png` und alle Antworten
von Claude in `bilder-probe.json`. Auf den eigenen PC holen, dort ausführen und `SERVER` ersetzen:

```bash
scp "SERVER:/opt/mundwerk/data/bilder-probe.*" .
```

Danach können beide weg:

```bash
rm /opt/mundwerk/data/bilder-probe.png /opt/mundwerk/data/bilder-probe.json
```

Sieht das gut aus, den Schalter unter „Verwaltung", „Bilder" einschalten.

**Rezept aus Foto** hat auch eine eigene Probe. Sie liest 1 bis 5 Fotos von **einem** Rezept aus einem
Ordner, in der Reihenfolge der Dateinamen, und zeigt Abschrift, Rezept, Rückfragen, Token, Kosten und
Dauer. Sie speichert kein Rezept und lässt die Fotos, wie sie sind. JPEG, PNG und WebP gehen. Auf dem
Server einen Ordner anlegen:

```bash
mkdir -p /opt/mundwerk/data/probe-fotos
```

Auf dem eigenen PC, in dem Ordner mit den Fotos. `SERVER` ersetzen:

```bash
scp seite1.jpg seite2.jpg "SERVER:/opt/mundwerk/data/probe-fotos/"
```

Wieder auf dem Server. Die App läuft mit einem eigenen Benutzer und muss die Fotos lesen dürfen:

```bash
chmod -R a+rX /opt/mundwerk/data/probe-fotos
```

```bash
cd /opt/mundwerk && docker compose exec app node server/src/probe-photos.ts /data/probe-fotos
```

Stehen mehrere Rezepte auf den Fotos, den Namen dahinter schreiben. Das sind dann zwei Aufrufe:

```bash
cd /opt/mundwerk && docker compose exec app node server/src/probe-photos.ts /data/probe-fotos "Name des Rezepts"
```

Danach den Ordner löschen. Er liegt nicht im Backup:

```bash
rm -r /opt/mundwerk/data/probe-fotos
```

Die Obergrenzen (8 $ im Monat, 20 Aufrufe je Person und Tag) ändert man in der Verwaltung. Preise:
https://platform.claude.com/docs/en/about-claude/pricing, in der App stehen sie in
`server/src/prices.ts`.

## Spracherkennung (Whisper)

Whisper läuft in einem eigenen Container ohne Internet und ohne Port nach außen und startet mit
der App. Das Modell lädt er bei der ersten Aufnahme und gibt den Speicher nach 5 Minuten Ruhe
wieder frei. Zustand und Auswahl stehen in der App unter „Verwaltung", „Spracherkennung".

Das Image ist rund 4 GB groß und wird nur neu gebaut, wenn sich in `whisper/` etwas ändert. Das
Modell (1,6 GB) kommt dabei von Hugging Face. Vor dem ersten Mal den freien Platz ansehen, 10 GB
sollten es sein:

```bash
df -h /var/lib/docker
```

**Das erste Update auf 1.7.0** läuft noch mit dem alten Skript. Es dauert wegen des Modells länger,
die alte Version läuft solange weiter. Lässt sich Whisper dabei nicht bauen, zum Beispiel weil
Hugging Face nicht antwortet, bleibt es bei der alten Version. Dann noch einmal:

```bash
/opt/mundwerk/scripts/deploy.sh --nochmal
```

Ab 1.7.0 hält ein Fehler beim Bauen von Whisper die App nicht mehr auf. Derselbe Befehl holt ihn
dann nach.

Speicher und Protokoll ansehen. Im Protokoll steht nie, was gesagt wurde:

```bash
cd /opt/mundwerk && docker stats --no-stream && docker compose logs --tail 30 whisper
```

Grenzen: App 512 MB, Whisper 2,6 GB. Reicht der Speicher nicht, stirbt nur der Prozess mit dem
Modell. Der Entwurf meldet es und lässt sich wiederholen, die App läuft weiter.

## Automatische Aktualisierung

Alle drei Minuten fragt der Server bei GitHub nach, ob es auf `main` etwas Neues gibt.
GitHub hat dabei keinen Zugang zum Server. Ablauf nach einem Merge:

1. Warten, bis die Prüfungen auf GitHub für diesen Stand grün sind
2. Backup
3. Holen, bauen, neu starten
4. Startet die neue Version nicht, läuft die alte weiter, auch bei Whisper
5. Antwortet nur der neue Whisper nicht, kommt der vorherige zurück und die App bleibt neu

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

## Mitteilungen

Es ist nichts einzurichten. Den Schlüssel dafür erzeugt die App beim ersten Start selbst und legt ihn in
die Datenbank. Damit ist er im Backup. Geht er verloren, müssen alle ihre Mitteilungen neu einschalten.

Der Server ruft dafür von sich aus Adressen bei `push.apple.com`, `fcm.googleapis.com`,
`updates.push.services.mozilla.com` und `notify.windows.com` auf, immer über Port 443. Eine Firewall für
ausgehende Verbindungen müsste das erlauben.

Klappt das Senden nicht, stehen im Protokoll der Dienst und die Fehlernummer, nie die Adresse eines Geräts:

```bash
cd /opt/mundwerk && docker compose logs app | grep Notification
```

## Backup

Gesichert werden Datenbank und Bilder, aber keine Aufnahmen und keine
Fotos von Entwürfen. Die liegen in `/opt/mundwerk/data/recordings` und `/opt/mundwerk/data/draft-photos`,
bis das Rezept gespeichert oder verworfen ist, höchstens 30 Tage. Originale, die jemand am Rezept
aufhebt, liegen bei den Bildern und sind im Backup. Es klappt mit laufender und mit gestoppter App,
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

Offene Entwürfe kommen mit zurück. Gibt es ihre Aufnahme nicht mehr, sagen sie das, dann hilft nur
neu erzählen. War der Text schon gehört, geht er nicht verloren.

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
| „Die Spracherkennung antwortet gerade nicht" | `docker compose ps -a` und `docker compose logs whisper`. Fehlt der Container ganz: `/opt/mundwerk/scripts/deploy.sh --nochmal`. |
| „Beim Zuhören ist die Spracherkennung ausgefallen" | Meist zu wenig Speicher. Im Protokoll von Whisper steht dann `died (SIGKILL)`. Später noch einmal versuchen, `free -m` ansehen. |
| „Aufräumen" fehlt im Editor, Aufnahmen kommen als reiner Text | Der Schlüssel fehlt oder das Modell steht nicht in der Preisliste. Der Grund steht unter „Verwaltung", „KI-Verbrauch". |
| „Gerade keine Verbindung" in der App | Handy ohne Internet oder App gestoppt. Die Oberfläche selbst ist auf dem Handy gespeichert. |
| Claude meldet, dass die Verbindung nicht klappt | Schlüssel in „Mein Konto“ prüfen, dann die beiden Befehle unter „Claude im Chat (MCP)“. Bei Claude lässt sich ein Schlüssel nicht ändern, den Connector dort entfernen und neu anlegen. |
| Mitteilungen kommen nicht an | Unter „Mein Konto", „Mitteilungen" eine Probe schicken. Fehlt der Knopf, sind sie auf diesem Gerät aus, zum Beispiel nach dem Abmelden. Kommt die Probe nicht, in den Einstellungen des Handys nachsehen und dann ins Protokoll. |
| „Diese Anfrage kam nicht aus Mundwerk" beim Anmelden | Die Adresse passt nicht zu `PUBLIC_ORIGIN` in `docker-compose.yml`. |

App anhalten und wieder starten:

```bash
cd /opt/mundwerk && docker compose stop
```

```bash
cd /opt/mundwerk && docker compose up -d --wait
```
