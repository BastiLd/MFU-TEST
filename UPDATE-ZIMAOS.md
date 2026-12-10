# WebHafen auf ZimaOS aktualisieren

## Kurzfassung: Update ohne Datenverlust

Alle Websites, Statistiken, Einstellungen, Tailscale-Adressen und GitHub-Verknüpfungen liegen im Container unter `/data`. Solange dieser Ordner als Volume auf die Zima eingehängt ist (Standard: `/DATA/AppData/webhafen/data`), überlebt er jedes Update. **Vor dem ersten Update einmal prüfen:**

1. ZimaOS → App **webhafen** → **Bearbeiten** → ganz nach unten zu **Volumes / Speicher** scrollen.
2. Dort muss eine Zeile mit **Container-Pfad `/data`** stehen (Host-Pfad z. B. `/DATA/AppData/webhafen/data`). Ab dieser Version zeigt auch **WebHafen → System → Status → Daten-Ordner** „dauerhaft gespeichert ✓“.
3. Fehlt die Zeile: **nicht aktualisieren**, sondern zuerst melden. Dann liegen die Daten nur im Container und müssen vorher gesichert werden.
4. Zusätzlich empfohlen: bei jeder Website **⚙ → 💾 Backup als ZIP** herunterladen.

Das eigentliche Update (das Image wird nach jedem Merge auf `main` automatisch gebaut, Status unter [GitHub Actions](https://github.com/BastiLd/MFU-TEST/actions/workflows/webhafen-image.yml)):

- **Portainer** (empfohlen): Containers → `webhafen` → **Recreate** → **Re-pull image** einschalten → Recreate. Volumes, Ports und Umgebungsvariablen (`ADMIN_PASSWORD`, `APP_SECRET`) bleiben erhalten.
- **Oder ZimaOS**: App **webhafen** → Bearbeiten → nichts ändern → **Speichern**. Falls ZimaOS dabei das alte Image weiterverwendet, vorher per SSH `docker pull ghcr.io/bastild/webhafen:latest` ausführen.

`APP_SECRET` niemals ändern: damit sind der Tailscale-Key und die GitHub-Tokens verschlüsselt.

## WebHafen selbst über Tailscale öffnen

In der **Übersicht** rechts unten auf **🔗 Über Tailscale erreichbar machen** klicken, Namen eingeben (Standard `webhafen`) und **Adresse erstellen**. Danach zeigt derselbe Knopf die Adresse `https://webhafen.<dein-tailnet>.ts.net` zum Öffnen oder Kopieren. Die Adresse ist immer privat (Tailscale Serve, kein Funnel) und funktioniert auf allen Geräten in deinem Tailnet. Voraussetzung wie bei den Websites: Auth-Key unter **System → Tailscale**, MagicDNS und HTTPS im Tailscale-Adminbereich aktiv.

## Server-Festplatten für Websites freigeben (z. B. eigene Film-Seite)

1. **Einmalig im Container einhängen:** ZimaOS → webhafen → Bearbeiten → **Volumes** → **+** → Host `/media` → Container `/hostdisks/media`, Zugriff **nur lesen**. Für weitere Ordner dasselbe Muster, z. B. Host `/DATA/Media` → Container `/hostdisks/Media`. Speichern.
2. In WebHafen bei der gewünschten Website **⚙ → 💽 Zugriff auf Server-Festplatten → ＋ Ordner freigeben**, Ordner auswählen, Adresse (z. B. `filme`) festlegen, **Einstellungen speichern**.
3. Die Dateien sind dann unter `http://ZIMA-IP:<port>/filme/...` (bzw. der Tailscale-Adresse der Website) abrufbar, mit Vor-/Zurückspulen bei Videos. Mit **Ordnerliste abrufbar** liefert `fetch('/filme/', { headers: { Accept: 'application/json' } })` die Dateiliste als JSON (Name, Größe, Datum, `is_dir`), damit die Website ihre Filme selbst auflisten kann. Versteckte Dateien (mit `.` am Anfang) werden nie ausgeliefert. Websites können freigegebene Ordner nur lesen.

Nur Ordner freigeben, die wirklich auf die Website sollen: jeder, der die Website öffnen kann, kann auch diese Dateien laden. Bei einer öffentlichen (Funnel-)Adresse wäre das das ganze Internet.

---

WebHafen unterstützt eigene HTTPS-Adressen je Website über Tailscale und Website-Updates direkt aus GitHub mit Branch-, Ordner- und Dateiauswahl. Das vorhandene Design bleibt bestehen. Websites, Tailscale-Verbindungen, GitHub-Konfiguration und Update-Sicherungen bleiben im vorhandenen Daten-Mount `/data` gespeichert.

Der GitHub-Workflow veröffentlicht das Image unter `ghcr.io/bastild/webhafen:latest` und zusätzlich mit dem jeweiligen Commit als Tag. Den erfolgreichen Lauf unter [GitHub Actions](https://github.com/BastiLd/MFU-TEST/actions/workflows/webhafen-image.yml) prüfen. Das lokale Docker-Archiv ist eine alternative Installationsmöglichkeit.

## Vorhandenes Image aus der Registry aktualisieren

Nach einem erfolgreichen Build unter GitHub Actions:

In der bestehenden ZimaOS-App **Bearbeiten → Bildname** auf `ghcr.io/bastild/webhafen` und **Tag** auf `latest` setzen. **Updates ignorieren** ausgeschaltet lassen. Danach speichern und die neue Version prüfen. Der bisherige Name `bastild/webhafen:latest` verweist auf Docker Hub und ist eine andere Image-Quelle.

Beim Einsatz von Portainer:

1. In Portainer den bestehenden WebHafen-Stack öffnen und **Update the stack → Re-pull image** wählen. Bei einem einzelnen Container **Recreate → Pull latest image** verwenden.
2. Den bisherigen Datenpfad auf `/data`, die veröffentlichten Ports, `ADMIN_PASSWORD` und `APP_SECRET` übernehmen.
3. WebHafen öffnen und unter **System → Tailscale** den Auth-Key hinterlegen.

Für eine neue Installation oder einen Wechsel zu einem Image-basierten Stack steht `docker-compose.zimaos.yml` bereit. Die darin verwendeten Standardports und `/DATA/AppData/webhafen/data` müssen deiner bestehenden Installation entsprechen. Nicht versehentlich einen zweiten Container auf denselben Ports starten.

## Lokal gebautes Image importieren

**Das unten genannte frühere Exportarchiv enthält den Tailscale-Stand vor der GitHub-Update-Funktion. Für die aktuelle Version das Registry-Image aus dem vorherigen Abschnitt verwenden.**

Das lokale Release heißt `webhafen:2026.10.25-tailscale` und ist für Linux auf x86-64 (AMD64) gebaut. Das Docker-Archiv ist `release/webhafen-2026.10.25-tailscale-amd64.tar.gz`. Es enthält das Image und keine Website-Daten oder Zugangsschlüssel.

1. Das Archiv auf die Zima kopieren, zum Beispiel nach `/DATA/AppData/webhafen/`.
2. Per SSH auf ZimaOS importieren:

   ```sh
   docker load -i /DATA/AppData/webhafen/webhafen-2026.10.25-tailscale-amd64.tar.gz
   ```

3. Im bestehenden Portainer-Stack die `image:`-Zeile auf `webhafen:2026.10.25-tailscale` ändern. **Re-pull image deaktiviert lassen**, da das Image bereits lokal importiert wurde. Den bestehenden Daten-Mount und alle Umgebungsvariablen beibehalten; dann den Stack aktualisieren.

Bei Verwendung der beiliegenden Compose-Datei alternativ `WEBHAFEN_IMAGE=webhafen:2026.10.25-tailscale` sowie das vorhandene Passwort und `APP_SECRET` setzen und `docker compose -f docker-compose.zimaos.yml up -d --pull never` ausführen. Auf dem Zielserver ist kein Build notwendig.

Nach einem erfolgreichen Wechsel lässt sich bei Bedarf mit dem bisherigen Image und demselben Daten-Mount zurückwechseln. Tailscale-Adressdaten im Store werden von älteren WebHafen-Versionen ignoriert; ältere Versionen verwalten diese Verbindungen nicht.

## Tailscale verbinden

- In der [Tailscale-Schlüsselverwaltung](https://login.tailscale.com/admin/settings/keys) einen **Reusable Auth-Key** erstellen, **Ephemeral** ausschalten und bei erforderlicher Gerätefreigabe **Pre-approved** aktivieren. Den Schlüssel direkt unter **WebHafen → System → Tailscale** eingeben. Für neu angelegte Website-Geräte muss der Schlüssel noch gültig sein.
- Unter [Tailscale → DNS](https://login.tailscale.com/admin/dns) **MagicDNS** und **HTTPS** aktivieren.
- Bei **Neue Website** oder **Website → Einstellungen → Eigene Adresse** auf **Create Domain using Tailscale** klicken, z. B. `bot-studio` eingeben und den Zugriff wählen.
- **Privat / Serve:** Zugriff über Tailscale, auch unterwegs. Das neue Website-Gerät bei Bedarf separat unter **Machines → Share** an Freunde freigeben.
- **Öffentlich / Funnel:** Zugriff aus dem Internet ohne Tailscale. Dafür muss Funnel in der Tailnet-Policy erlaubt sein. Öffentliche Websites mit privaten Inhalten brauchen einen eigenen Login.

Die tatsächliche Adresse wird nach dem erfolgreichen Tailscale-Login übernommen: `https://<name>.<dein-tailnet>.ts.net`. Weicht der von Tailscale vergebene Name wegen einer Belegung vom gewünschten Namen ab, lehnt WebHafen die Einrichtung ab. Dann einen freien Namen wählen. Die bestehende Tailscale-Installation auf ZimaOS und ihre Gerätefreigaben werden nicht verändert.

Nach einem Einrichtungsfehler ausdrücklich **Erneut versuchen** wählen. Kann eine alte öffentliche Route nicht sicher zurückgesetzt werden, wird der betroffene Gerätezustand stillgelegt. In diesem Fall die Adresse in WebHafen entfernen, das alte Gerät in Tailscale löschen und die Adresse neu erstellen. Freunde anschließend am neuen Gerät wieder freigeben.

Der gespeicherte Auth-Key wird mit `APP_SECRET` verschlüsselt. Mitgelieferte Beispielwerte werden für das Speichern eines Keys abgewiesen: falls noch ein solcher Wert gesetzt ist, vor dem ersten Verknüpfen einmalig einen eigenen langen Zufallstext setzen. Danach diesen Wert bei Updates erhalten und den vorhandenen `/data`-Mount weiterverwenden. Bestehende Tailscale-Sitzungen überleben den Austausch des Images. Ein Docker-Socket, privilegierter Modus, Host-Netzwerk oder `/dev/net/tun` werden nicht benötigt.

## Image selbst bauen

```sh
docker build --build-arg WEBHAFEN_VERSION=2026.10.25-tailscale -t webhafen:2026.10.25-tailscale .
```

Der GitHub-Workflow prüft JavaScript und Regressionstests, baut das Image und veröffentlicht nach einem Push auf `main` die Tags `ghcr.io/bastild/webhafen:latest` und `ghcr.io/bastild/webhafen:<commit-sha>`. Den neuen Registry-Stand erst nach einem erfolgreich abgeschlossenen Build abrufen.

Tailscale wird aus dem offiziellen Image `tailscale/tailscale:v1.104.2` mit festgelegtem Manifest-Digest übernommen. Die [Tailscale-Dokumentation zu Funnel](https://tailscale.com/docs/features/tailscale-funnel) und die [Serve-Dokumentation](https://tailscale.com/docs/features/tailscale-serve) beschreiben Voraussetzungen und Zugriffsarten.
