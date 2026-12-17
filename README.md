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

`GET /health` auf `127.0.0.1` prüft, ob der HTTP-Prozess antwortet. Caddy-Logs lassen sich über Loki abfragen.
