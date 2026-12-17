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
