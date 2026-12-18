import express from "express";
import { connect } from "@nats-io/transport-node";
import { AckPolicy, jetstream, jetstreamManager, type JsMsg } from "@nats-io/jetstream";
import { pollEveryMinute, storeAndAck } from "./consumers.js";
import { caddyEntry, writeCaddyLogs } from "./loki.js";
import { readConfig } from "./config.js";
import { httpLogsHandler } from "./http-logs.js";

async function main() {
    const config = readConfig();
    const nc = await connect({
        servers: config.natsUrl,
        maxReconnectAttempts: -1,
    });
    const stream = "CADDY_LOGS";
    const durable = "core-caddy-logs";
    const manager = await jetstreamManager(nc);
    await manager.consumers.add(stream, {
        durable_name: durable,
        ack_policy: AckPolicy.Explicit,
    });
    const logs = await jetstream(nc).consumers.get(stream, durable);

    pollEveryMinute(logs, async (messages) => {
        const accepted: JsMsg[] = [];
        const entries: [string, string][] = [];
        for (const message of messages) {
            try {
                entries.push(caddyEntry(message.string()));
                accepted.push(message);
            } catch (error) {
                console.error(`Invalid Caddy log at sequence ${message.seq}`, error);
            }
        }
        await storeAndAck(accepted, () => writeCaddyLogs(config.lokiUrl, entries));
    }, stream);

    const app = express();
    app.get("/health", (_req, res) => res.json({ ok: true }));
    app.get("/httplogs", httpLogsHandler(config.lokiUrl));

    app.listen(config.port, config.host, () => {
        console.log(`kehrwasser-core listening on ${config.host}:${config.port}`);
    });
}

void main().catch((error) => {
    console.error("Could not start kehrwasser-core", error);
    process.exit(1);
});
