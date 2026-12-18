import assert from "node:assert/strict";
import { test } from "node:test";
import { storeAndAck } from "../src/consumers.js";
import { caddyEntry } from "../src/loki.js";

test("a Caddy log uses the original timestamp and JSON line", () => {
    const line = '{"ts":1797469357.125,"status":200}';
    const entry = ["1797469357125000000", line];

    assert.deepEqual(caddyEntry(line), entry);
    assert.deepEqual(caddyEntry(JSON.stringify({ message: line })), entry);
    assert.throws(() => caddyEntry('{"status":200}'), /timestamp/);
});

test("messages are acknowledged only after the target writes successfully", async () => {
    const calls: string[] = [];
    const message = { ack: () => { calls.push("ack"); } };

    await assert.rejects(storeAndAck([message], async () => {
        throw new Error("Offline");
    }), /Offline/);
    assert.equal(calls.length, 0);

    await storeAndAck([message], async () => { calls.push("write"); });
    assert.deepEqual(calls, ["write", "ack"]);
});

test("service addresses and bind host can be configured independently", async () => {
    const { readConfig } = await import("../src/config.js");
    const config = readConfig({
        HOST: "0.0.0.0",
        PORT: "3000",
        DATABASE_URL: "postgresql://core:secret@postgres:5432/core",
        LOKI_URL: "http://loki:3100",
        NATS_URL: "nats://host.docker.internal:14222",
    });

    assert.equal(config.host, "0.0.0.0");
    assert.equal(config.port, 3000);
    assert.equal(config.databaseUrl, "postgresql://core:secret@postgres:5432/core");
    assert.equal(config.lokiUrl, "http://loki:3100");
    assert.equal(config.natsUrl, "nats://host.docker.internal:14222");
    assert.equal(readConfig({}).host, "127.0.0.1");
    assert.throws(() => readConfig({ DATABASE_URL: "http://postgres" }), /PostgreSQL/);
});
