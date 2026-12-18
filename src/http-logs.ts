import type { RequestHandler } from "express";

// Product tokens, not verified crawler identities. Google-Extended is not a User-Agent.
const crawlers = [
    "OAI-SearchBot", "GPTBot", "ChatGPT-User",
    "Claude-SearchBot", "ClaudeBot", "Claude-User",
    "Googlebot", "GoogleOther", "bingbot",
    "PerplexityBot", "Perplexity-User", "Applebot", "DuckDuckBot", "CCBot", "Amazonbot",
];
const crawlerNames = new Map(crawlers.map(name => [name.toLowerCase(), name]));
export const crawlerUserAgentPattern = String.raw`(?i)^.*?(?:^|[\s;(])(${crawlers.join("|")})(?:$|[\s;/)]).*$`;

export function coverageQuery(host: string, days: number) {
    const pattern = JSON.stringify(crawlerUserAgentPattern);
    return [
        "sum by (crawler, path) (count_over_time(",
        '{job="caddy", host="koala"}',
        `| json domain="request.host", uri="request.uri", method="request.method", status="status", user_agent=${JSON.stringify('request.headers["User-Agent"][0]')}`,
        `| domain=${JSON.stringify(host)}`,
        '| method="GET" | status="200"',
        `| user_agent =~ ${pattern}`,
        '| label_format crawler=`{{ regexReplaceAll ' + pattern + ' .user_agent "$1" | lower }}`',
        '| label_format path=`{{ regexReplaceAll "[?].*$" .uri "" }}`',
        '| path =~ "/.*" | __error__=""',
        `[${days}d]))`,
    ].join("\n");
}

type CoverageRow = { crawler: string; path: string; requests: number };

export async function readCoverage(lokiUrl: string, host: string, days: number, request: typeof fetch = fetch): Promise<CoverageRow[]> {
    const url = new URL("/loki/api/v1/query", lokiUrl);
    url.searchParams.set("query", coverageQuery(host, days));
    const response = await request(url, { signal: AbortSignal.timeout(10_000) });
    if (!response.ok) throw new Error(`Loki query failed (HTTP ${response.status})`);

    const body = await response.json() as { status?: string; data?: { resultType?: string; result?: { metric?: { crawler?: string; path?: string }; value?: unknown[] }[] } };
    if (body?.status !== "success" || body.data?.resultType !== "vector" || !Array.isArray(body.data.result)) {
        throw new Error("Invalid Loki coverage response");
    }
    return body.data.result.map(row => {
        const crawler = crawlerNames.get(row?.metric?.crawler ?? "");
        const path = row?.metric?.path;
        const count = row?.value?.[1];
        const requests = typeof count === "string" && count.trim() !== "" ? Number(count) : NaN;
        if (!crawler || typeof path !== "string" || !path.startsWith("/") || !Number.isSafeInteger(requests) || requests < 1) {
            throw new Error("Invalid Loki coverage row");
        }
        return { crawler, path, requests };
    });
}

export function httpLogsHandler(lokiUrl: string, request: typeof fetch = fetch): RequestHandler {
    return async (req, res) => {
        const { template, host = "www.kehrwasser.com", days = "30" } = req.query;
        if (template !== "coverage") {
            res.status(400).json({ error: "Unknown or missing template; use coverage" });
            return;
        }
        if (typeof host !== "string" || !/^[a-z0-9](?:[a-z0-9.-]{0,251}[a-z0-9])?$/i.test(host)
            || typeof days !== "string" || !/^(?:[1-9]|[12]\d|30)$/.test(days)) {
            res.status(400).json({ error: "Invalid host or days (1–30)" });
            return;
        }
        try {
            res.json(await readCoverage(lokiUrl, host, Number(days), request));
        } catch {
            res.status(502).json({ error: "Could not query Loki" });
        }
    };
}
