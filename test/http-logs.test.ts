import assert from "node:assert/strict";
import { test } from "node:test";
import { crawlerUserAgentPattern, coverageQuery, readCoverage, httpLogsHandler } from "../src/http-logs.js";
import type { Request, Response as ExpressResponse } from "express";

const result = (rows: unknown[]) => Response.json({
    status: "success", data: { resultType: "vector", result: rows },
});

test("coverage recognizes known crawler product tokens, not ordinary browsers or unrelated substrings", () => {
    const pattern = new RegExp(crawlerUserAgentPattern.replace("(?i)", ""), "i");
    for (const [ua, crawler] of [
        ["Mozilla/5.0 (compatible; OAI-SearchBot/1.0; +https://openai.com/searchbot)", "OAI-SearchBot"],
        ["GPTBot/1.2", "GPTBot"],
        ["Mozilla/5.0 (compatible; bingbot/2.0)", "bingbot"],
        ["Claude-SearchBot", "Claude-SearchBot"],
        ["Perplexity-User/1.0", "Perplexity-User"],
    ]) assert.equal(pattern.exec(ua)?.[1], crawler);
    for (const ua of ["", "Mozilla/5.0 Chrome/120.0 Safari/537.36", "FakeGPTBot/1.0", "GPTBot-Fake", "https://example.com/GPTBot"]) {
        assert.equal(pattern.test(ua), false, ua);
    }
});

test("coverage query filters the existing Caddy JSON fields and groups by crawler and path", () => {
    const query = coverageQuery("www.kehrwasser.com", 7);
    assert.match(query, /\{job="caddy", host="koala"\}/);
    assert.ok(query.includes(JSON.stringify('request.headers["User-Agent"][0]')));
    assert.ok(query.includes(`| user_agent =~ ${JSON.stringify(crawlerUserAgentPattern)}`));
    assert.ok(query.includes('| domain="www.kehrwasser.com"'));
    assert.ok(query.includes('| method="GET"'));
    assert.ok(query.includes('| status="200"'));
    assert.ok(query.includes('regexReplaceAll "[?].*$" .uri ""'));
    assert.ok(query.includes('sum by (crawler, path)'));
    assert.ok(query.includes('| __error__=""'));
    assert.match(query, /\[7d\]/);
});

test("coverage queries Loki once and returns normalized counts without returning raw logs", async () => {
    const requests: URL[] = [];
    const fakeFetch: typeof fetch = async (input) => {
        requests.push(new URL(String(input)));
        return result([
            { metric: { crawler: "oai-searchbot", path: "/loesungen" }, value: [1797500000, "12"] },
            { metric: { crawler: "gptbot", path: "/story" }, value: [1797500000, "4"] },
        ]);
    };
    assert.deepEqual(await readCoverage("http://loki:3100", "www.kehrwasser.com", 7, fakeFetch), [
        { crawler: "OAI-SearchBot", path: "/loesungen", requests: 12 },
        { crawler: "GPTBot", path: "/story", requests: 4 },
    ]);
    assert.equal(requests.length, 1);
    assert.equal(requests[0].pathname, "/loki/api/v1/query");
    assert.equal(requests[0].searchParams.get("query"), coverageQuery("www.kehrwasser.com", 7));
});

test("empty results are not errors; failed or invalid Loki responses are errors", async () => {
    assert.deepEqual(await readCoverage("http://loki:3100", "www.kehrwasser.com", 30, async () => result([])), []);
    await assert.rejects(readCoverage("http://loki:3100", "www.kehrwasser.com", 30, async () => new Response(null, { status: 503 })), /503/);
    await assert.rejects(readCoverage("http://loki:3100", "www.kehrwasser.com", 30, async () => result([
        { metric: { crawler: "gptbot", path: "/story" }, value: [0, "NaN"] },
    ])), /Invalid Loki/);
});

async function invoke(query: Request["query"], fakeFetch: typeof fetch) {
    let status = 200;
    let body: unknown;
    const response = {
        status(code: number) { status = code; return this; },
        json(value: unknown) { body = value; return this; },
    };
    await httpLogsHandler("http://loki:3100", fakeFetch)({ query } as Request, response as unknown as ExpressResponse, () => {});
    return { status, body };
}

test("HTTP template validates its parameters before querying Loki", async () => {
    const noFetch: typeof fetch = async () => { assert.fail("Loki must not be called"); };
    for (const query of [
        {}, { template: "raw" }, { template: ["coverage", "raw"] },
        { template: "coverage", days: "31" }, { template: "coverage", days: "0" },
        { template: "coverage", host: 'x"} | json' },
    ]) assert.equal((await invoke(query, noFetch)).status, 400);
    const response = await invoke({ template: "coverage" }, async (input) => {
        assert.equal(new URL(String(input)).searchParams.get("query"), coverageQuery("www.kehrwasser.com", 30));
        return result([]);
    });
    assert.deepEqual(response, { status: 200, body: [] });
});

test("HTTP template reports Loki unavailability rather than a misleading empty coverage", async () => {
    const response = await invoke({ template: "coverage" }, async () => { throw new Error("offline"); });
    assert.equal(response.status, 502);
});
