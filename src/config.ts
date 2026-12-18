export function readConfig(env: NodeJS.ProcessEnv = process.env) {
    return {
        host: env.HOST ?? "127.0.0.1",
        port: Number(env.PORT ?? 3000),
        natsUrl: env.NATS_URL ?? "nats://127.0.0.1:14222",
        lokiUrl: env.LOKI_URL ?? "http://127.0.0.1:3100",
    };
}
