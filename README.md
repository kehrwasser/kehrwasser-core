# kehrwasser-core

Interner Express-Dienst auf Poseidon. Zwei Durable Consumer holen beim Start und anschließend jede Minute bis zu 1.000 Nachrichten je Stream von Koala. Caddy-Logs gehen an Loki, Submissions an MongoDB.

## Lokal laufen lassen

Node.js 22 oder neuer. Auf Poseidon muss der SSH-Tunnel zum Koala-Broker offen sein. Die Defaults erwarten MongoDB und Loki auf Poseidon und NATS hinter dem Tunnel auf Port 14222.

```bash
npm ci
npm test
npm run typecheck
npm start
```

| Variable | Default |
|---|---|
| `NATS_URL` | `nats://127.0.0.1:14222` |
| `MONGO_URL` | `mongodb://127.0.0.1:27017` |
| `MONGO_DB` | `kehrwasser` |
| `LOKI_URL` | `http://127.0.0.1:3100` |
| `PORT` | `3000` |

## Datenfluss

| Stream / Subject | Ziel |
|---|---|
| `CADDY_LOGS` | Loki mit Labels `job=caddy` und `host=koala` |
| `submissions.appointments` | MongoDB `appointments` |
| `submissions.applications` | MongoDB `applications` |
| `submissions.registrations` | MongoDB `registrations` |

Die Streams müssen bereits existieren. Der Dienst legt seine Consumer `core-caddy-logs` und `core-submissions` an. Er bestätigt erst nach erfolgreichem Schreiben. MongoDB nutzt Stream-Erstellungszeit und Sequenz als Dokument-ID und behandelt erneute Zustellung derselben Nachricht als Upsert. Die Zustellung an Loki kann bei einem Retry Duplikate erzeugen.

## API

Die API lauscht auf `127.0.0.1`. Für `/api/appointments`, `/api/applications` und `/api/registrations` gibt es jeweils `GET` und `POST` sowie `GET`, `PATCH` und `DELETE` auf `/:id`. Listen liefern bis zu 100 Dokumente. `GET /health` meldet, dass der HTTP-Prozess antwortet.

Interne POSTs schreiben direkt in MongoDB. Website-Formulare publizieren weiterhin über Astro. Der Dienst validiert den gemeinsamen Vertrag mit `name`, `email` und dem zum Subject gehörenden `type`. Zusätzliche Formularfelder bleiben erhalten.
