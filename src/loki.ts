export function caddyEntry(payload: string): [string, string] {
    const value = JSON.parse(payload);
    const line = typeof value?.message === "string" ? value.message : payload;
    const log = line === payload ? value : JSON.parse(line);

    if (typeof log?.ts !== "number" || !Number.isFinite(log.ts) || log.ts < 0) {
        throw new Error("Missing Caddy timestamp");
    }

    return [log.ts.toFixed(9).replace(".", ""), line];
}

export async function writeCaddyLogs(lokiUrl: string, values: [string, string][]) {
    values.sort(([left], [right]) => left.length - right.length || left.localeCompare(right));

    const response = await fetch(new URL("/loki/api/v1/push", lokiUrl), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
            streams: [{ stream: { job: "caddy", host: "koala" }, values }],
        }),
        signal: AbortSignal.timeout(10_000),
    });

    if (response.status !== 204) throw new Error(`Loki push failed (HTTP ${response.status})`);
}
