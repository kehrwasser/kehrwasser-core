import { connect } from "@nats-io/transport-node";
import { AckPolicy, jetstream, jetstreamManager, type JsMsg } from "@nats-io/jetstream";
import { MongoClient } from "mongodb";
import { createApp } from "./app.js";
import { pollEveryMinute, storeAndAck } from "./consumers.js";
import { caddyEntry, writeCaddyLogs } from "./loki.js";
import { mongoSubmissions, submissionFromMessage } from "./submissions.js";

async function main() {
    const nc = await connect({
        servers: process.env.NATS_URL ?? "nats://127.0.0.1:14222",
        maxReconnectAttempts: -1,
    });
    const mongo = new MongoClient(process.env.MONGO_URL ?? "mongodb://127.0.0.1:27017");
    const lokiUrl = process.env.LOKI_URL ?? "http://127.0.0.1:3100";
    await mongo.connect();

    const store = mongoSubmissions(mongo.db(process.env.MONGO_DB ?? "kehrwasser"));
    const js = jetstream(nc);
    const manager = await jetstreamManager(nc);

    async function pullConsumer(stream: string, name: string) {
        await manager.consumers.add(stream, {
            durable_name: name,
            ack_policy: AckPolicy.Explicit,
        });
        return js.consumers.get(stream, name);
    }

    const logs = await pullConsumer("CADDY_LOGS", "core-caddy-logs");
    const submissions = await pullConsumer("SUBMISSIONS", "core-submissions");
    const { created } = await manager.streams.info("SUBMISSIONS");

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
        await storeAndAck(accepted, () => writeCaddyLogs(lokiUrl, entries));
    }, "CADDY_LOGS");

    pollEveryMinute(submissions, async (messages) => {
        for (const message of messages) {
            try {
                await storeAndAck([message], async () => {
                    const submission = submissionFromMessage(message.subject, message.json());
                    await store.ingest(`SUBMISSIONS:${created}:${message.seq}`, submission);
                });
            } catch (error) {
                console.error(`Submission at sequence ${message.seq} failed`, error instanceof Error ? error.name : "UnknownError");
            }
        }
    }, "SUBMISSIONS");

    const port = Number(process.env.PORT ?? 3000);
    createApp(store).listen(port, "127.0.0.1", () => {
        console.log(`kehrwasser-core listening on 127.0.0.1:${port}`);
    });
}

void main().catch((error) => {
    console.error("Could not start kehrwasser-core", error);
    process.exit(1);
});
