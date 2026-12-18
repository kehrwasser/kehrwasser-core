# kehrwasser-core

Interner Dienst auf Poseidon. Der Durable Consumer `core-caddy-logs` holt beim Start und anschließend jede Minute bis zu 1.000 Nachrichten aus `CADDY_LOGS` auf Koala. Der Dienst schreibt die Caddy-Logs mit den Labels `job=caddy` und `host=koala` nach Loki und bestätigt die Nachrichten nach erfolgreichem Schreiben. Ein Retry kann Duplikate in Loki erzeugen.

## Start

Node.js 22 oder neuer. Der Stream `CADDY_LOGS` muss bereits existieren. Die Defaults erwarten Loki auf Poseidon und NATS hinter dem SSH-Tunnel nach Koala.

```bash
npm ci
npm test
npm run typecheck
npm start
```

| Variable | Default |
|---|---|
| `NATS_URL` | `nats://127.0.0.1:14222` |
| `LOKI_URL` | `http://127.0.0.1:3100` |
| `PORT` | `3000` |
| `HOST` | `127.0.0.1` |

`GET /health` auf `127.0.0.1` prüft, ob der HTTP-Prozess antwortet.

### HTTP-Log-Templates

```bash
curl 'http://127.0.0.1:3000/httplogs?template=coverage&host=www.kehrwasser.com&days=30'
```

In der Compose-Installation den konfigurierten Core-Host-Port verwenden (Default: 3001).
`coverage` ist ein registriertes LogQL-Template: Es nutzt die vorhandenen Caddy-Logs
(`job=caddy`, `host=koala`) und filtert auf bekannte Crawler-User-Agents, erfolgreiche
GET-Requests (HTTP 200) und den angegebenen Website-Host (`request.host`, exakt).
`host` ist optional (Default: `www.kehrwasser.com`); `days` erlaubt 1–30 Tage (Default: 30).
Die Antwort enthält aggregierte Zugriffe je Crawler und Pfad, ohne Query-Parameter:

```json
[{"crawler":"OAI-SearchBot","path":"/loesungen","requests":12}]
```

User-Agents sind lediglich behauptete Identitäten; es findet keine IP-Verifikation statt.
Die Liste enthält bekannte Such-, Trainings- und nutzerinitiierte KI-Crawler. Normale
Browser und nicht gelistete User-Agents werden ausgeschlossen. Auch Asset-Pfade können
in der Antwort enthalten sein. Der Client berechnet die eigentliche Crawl Coverage durch
Abgleich mit der Sitemap. Ungültige Templates/Parameter ergeben HTTP 400, Loki-Fehler
HTTP 502 und eine erfolgreiche Abfrage ohne Treffer `[]`.
Die API ist wie `/health` nur für vertrauenswürdige interne Clients vorgesehen; sie
nimmt keine freien LogQL-Abfragen entgegen und darf nicht öffentlich exponiert werden.

## Docker Compose / Deployment

Der Stack auf Poseidon besteht aus Core und Loki 3.7.
Nur Core veröffentlicht den Host-Port 3001 im LAN (`CORE_HOST_PORT`, frei konfigurierbar). Loki wird ausschließlich über das
Compose-Netzwerk angesprochen und speichert Daten in einem benannten Volume.
`/health` prüft den HTTP-Prozess, nicht die
Gesundheit aller Abhängigkeiten. Ein vollständiger Readiness-Check folgt später. Loki hat in diesem ersten
Setup noch keine automatische Aufbewahrungs-/Löschfrist; Speicherbedarf beobachten.

Build und Veröffentlichung erfolgen lokal auf dem Mac mit Just und Docker,
ohne GitHub Actions. Das Dockerfile kompiliert TypeScript und benötigt zur
Laufzeit kein tsx. Das Image wird für Linux/amd64 (NUC) gebaut.

### Einmalige Einrichtung

Auf Mac und Poseidon bei GHCR anmelden (`docker login ghcr.io`, mit einem
geeigneten Token: Schreibrecht für den Mac, Leserecht auf Poseidon bei privatem
Image). Auf Poseidon wird nur Docker mit Compose v2 (`--wait`) benötigt,
kein Just. Alle Just-Kommandos werden lokal auf dem Mac ausgeführt.
Der SSH-Benutzer benötigt Zugriff auf den Docker-Daemon ohne `sudo` (z. B.
über eine bereits eingerichtete Docker-Berechtigung). Bei der ersten Einrichtung
kann `sudo` für das Anlegen von `/opt/kehrwasser-core` erforderlich sein.
`just bootstrap` legt dieses Verzeichnis bei Bedarf an, überträgt Compose-,
Loki- und Beispielkonfiguration, ermittelt den Gateway von `nats-access` direkt
auf Poseidon und erzeugt `.env` mit Dateirechten 600, sofern noch keine existiert.
Eine vorhandene `.env` bleibt unverändert. Keine Zugangsdaten committen.

Vor dem Bootstrap muss aus dem Infrastruktur-Repository `playbooks/nats-access.yml`
ausgeführt worden sein. Das externe Netzwerk `nats-access` gehört der Infrastruktur;
Core tritt ihm zusätzlich zum eigenen Compose-Netzwerk bei, Loki nicht.
Das Playbook prüft den bestehenden Stream CADDY_LOGS. Just übernimmt die
Gateway-Ermittlung bei der Ersteinrichtung; die von Ansible gemeldete URL
muss nicht manuell übertragen werden.
Das Zugangsnetzwerk bleibt bei Compose-Deployments erhalten.

Falls der konfigurierte Host-Port bereits belegt ist oder Loki mit vorhandenen Daten
auf Poseidon läuft, den Wechsel und die Übernahme der Loki-Daten separat
planen. Dieses Compose-Setup legt zunächst neue Volumes an.

### Release und Deployment

Auf dem Mac:

```bash
just release 1.0.0
```

Tags eindeutig vergeben und bereits veröffentlichte Tags nicht überschreiben.
Erstmaliges Deployment vom Mac über SSH:

```bash
just bootstrap local-server 1.0.0
```

Bei einer neuen Version auf dem Mac:

```bash
just release 1.1.0
just deploy local-server 1.1.0
```

Die gewünschte Version wird in `.core-version.env` auf dem Server persistiert.
`just deploy` zieht über SSH ausschließlich das Core-Image und gleicht Core
mit dem Sollzustand ab; Loki wird nicht neu gestartet. Compose- und
Loki-Konfiguration werden bei Änderungen mit `just sync-config local-server`
übertragen. `just bootstrap local-server VERSION` synchronisiert sie und gleicht
den gesamten Stack ab. Eine vorhandene `.env` wird nicht überschrieben.
Deployments nacheinander ausführen. Bei einem Fehler bleibt die gewünschte
Version gespeichert; ein Rollback ist manuell möglich:

```bash
just deploy local-server 1.0.0
```

Dabei wird nur das Core-Image zurückgesetzt, keine Loki-Daten oder Konfiguration.
Unterbrechungsfreiheit ist mit einer Core-Instanz nicht gewährleistet.
`just status local-server` und `just logs local-server` zeigen vom Mac aus den aktuellen Zustand.
