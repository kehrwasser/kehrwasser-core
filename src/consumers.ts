import type { Consumer, JsMsg } from "@nats-io/jetstream";

export async function storeAndAck<T extends { ack(): void }>(
    messages: T[],
    store: (messages: T[]) => Promise<void>,
) {
    if (messages.length === 0) return;
    await store(messages);
    for (const message of messages) message.ack();
}

export function pollEveryMinute(
    consumer: Consumer,
    handle: (messages: JsMsg[]) => Promise<void>,
    name: string,
) {
    let running = false;

    async function poll() {
        if (running) return;
        running = true;
        try {
            const batch = await consumer.fetch({ max_messages: 1_000, expires: 2_000 });
            const messages = [];
            for await (const message of batch) messages.push(message);
            if (messages.length > 0) await handle(messages);
        } catch (error) {
            console.error(`${name} poll failed`, error);
        } finally {
            running = false;
        }
    }

    void poll();
    setInterval(() => void poll(), 60_000);
}
