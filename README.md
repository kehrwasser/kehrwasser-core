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

`GET /health` auf `127.0.0.1` prüft, ob der HTTP-Prozess antwortet. Caddy-Logs lassen sich über Loki abfragen.

## Docker Compose / Deployment

Der Stack auf Poseidon besteht aus Core und Loki 3.7.
Nur Core veröffentlicht Port 3000 im LAN. Loki wird ausschließlich über das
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
Das Verzeichnis `/opt/kehrwasser-core` mit Schreibrechten für den
Deployment-Benutzer anlegen. Aus dem Projektverzeichnis auf dem Mac
`compose.yaml`, `loki-config.yaml` und `.env.example` dorthin kopieren:

```bash
scp compose.yaml loki-config.yaml .env.example poseidon:/opt/kehrwasser-core/
```

Auf Poseidon `.env.example` als `.env` kopieren, Dateirechte auf 600 setzen
und `NATS_URL` bei Bedarf an den erreichbaren Tunnel anpassen.
Keine Zugangsdaten committen.

`NATS_URL` muss aus dem Core-Container erreichbar sein. Das Beispiel
`host.docker.internal:14222` funktioniert nur, wenn der NATS-SSH-Tunnel
auch auf einer vom Docker-Bridge-Netz erreichbaren Host-Adresse lauscht;
ein ausschließlich an 127.0.0.1 gebundener Tunnel genügt nicht. Vor dem
Start prüfen und ggf. auf die Bridge-Adresse beschränkt bereitstellen,
nicht im LAN freigeben. Der vorhandene Stream CADDY_LOGS bleibt unverändert.

Falls bereits ein Core-Prozess auf Port 3000 oder Loki mit vorhandenen Daten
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
just bootstrap poseidon 1.0.0
```

Bei einer neuen Version auf dem Mac:

```bash
just release 1.1.0
just deploy poseidon 1.1.0
```

Die gewünschte Version wird in `.core-version.env` auf dem Server persistiert.
`just deploy` zieht über SSH ausschließlich das Core-Image und gleicht Core
mit dem Sollzustand ab; Loki wird nicht neu gestartet. Compose- und
Loki-Konfiguration werden bei Änderungen separat auf den Server kopiert.
Deployments nacheinander ausführen. Bei einem Fehler bleibt die gewünschte
Version gespeichert; ein Rollback ist manuell möglich:

```bash
just deploy poseidon 1.0.0
```

Dabei wird nur das Core-Image zurückgesetzt, keine Loki-Daten oder Konfiguration.
Unterbrechungsfreiheit ist mit einer Core-Instanz nicht gewährleistet.
`just status poseidon` und `just logs poseidon` zeigen vom Mac aus den aktuellen Zustand.
