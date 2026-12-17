import assert from "node:assert/strict";
import { once } from "node:events";
import { test } from "node:test";
import { createApp } from "../src/app.js";
import { storeAndAck } from "../src/consumers.js";
import { caddyEntry } from "../src/loki.js";
import { submissionFromMessage } from "../src/submissions.js";

test("a submission keeps extra fields and must match its subject", () => {
    const appointment = {
        type: "appointment", name: "Test", email: "test@example.com",
        from: "2026-12-17T14:00:00Z", to: "2026-12-17T15:00:00Z",
    };

    assert.deepEqual(submissionFromMessage("submissions.appointments", appointment), appointment);
    assert.throws(() => submissionFromMessage("submissions.applications", appointment), /does not match/);
    assert.throws(() => submissionFromMessage("submissions.unknown", appointment), /Unknown/);
    assert.throws(() => submissionFromMessage("submissions.appointments", { type: "appointment" }));
});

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

test("appointments API creates, lists, reads, updates and deletes a record", async (t) => {
    type Store = Parameters<typeof createApp>[0];
    type Document = Awaited<ReturnType<Store["create"]>>;
    let current: Document | null = null;
    const store: Store = {
        async create(submission) {
            assert.equal(submission.type, "appointment");
            current = { ...submission, _id: "test-id" };
            return current;
        },
        async get() { return current; },
        async list() { return current ? [current] : []; },
        async update(_type, _id, changes) {
            if (current) current = { ...current, ...changes };
            return current;
        },
        async remove() {
            if (!current) return false;
            current = null;
            return true;
        },
    };

    const server = createApp(store).listen(0, "127.0.0.1");
    t.after(() => server.close());
    await once(server, "listening");
    const address = server.address();
    assert(address && typeof address !== "string");
    const base = `http://127.0.0.1:${address.port}/api/appointments`;
    const item = `${base}/test-id`;
    const send = (method: string, url: string, body: object) => fetch(url, {
        method, body: JSON.stringify(body), headers: { "Content-Type": "application/json" },
    });

    assert.equal((await send("POST", base, {})).status, 400);
    assert.equal((await send("POST", base, { name: "Test", email: "test@example.com" })).status, 201);
    assert.equal((await (await fetch(base)).json()).length, 1);
    assert.equal((await fetch(item)).status, 200);
    assert.equal((await send("PATCH", item, { type: "application" })).status, 400);
    const updated = await send("PATCH", item, { name: "Updated" });
    assert.equal(updated.status, 200);
    assert.equal((await updated.json()).name, "Updated");
    assert.equal((await fetch(item, { method: "DELETE" })).status, 204);
    assert.equal((await fetch(item)).status, 404);
});
