import express from "express";
import {
    collections,
    submissionChanges,
    submissionFields,
    type mongoSubmissions,
    type SubmissionType,
} from "./submissions.js";

type Store = Omit<ReturnType<typeof mongoSubmissions>, "ingest">;

export function createApp(store: Store) {
    const app = express();
    app.use(express.json());
    app.get("/health", (_req, res) => res.json({ ok: true }));

    for (const type of Object.keys(collections) as SubmissionType[]) {
        const path = `/api/${collections[type]}`;

        app.get(path, async (_req, res) => {
            res.json(await store.list(type));
        });

        app.post(path, async (req, res) => {
            const parsed = submissionFields.safeParse(req.body);
            if (!parsed.success || (parsed.data.type !== undefined && parsed.data.type !== type)) {
                res.status(400).json({ error: "Invalid submission" });
                return;
            }

            res.status(201).json(await store.create({ ...parsed.data, type }));
        });

        app.get(`${path}/:id`, async (req, res) => {
            const submission = await store.get(type, req.params.id);
            res.status(submission ? 200 : 404).json(submission ?? { error: "Not found" });
        });

        app.patch(`${path}/:id`, async (req, res) => {
            const parsed = submissionChanges.safeParse(req.body);
            if (!parsed.success) {
                res.status(400).json({ error: "Invalid update" });
                return;
            }

            const submission = await store.update(type, req.params.id, parsed.data);
            res.status(submission ? 200 : 404).json(submission ?? { error: "Not found" });
        });

        app.delete(`${path}/:id`, async (req, res) => {
            if (await store.remove(type, req.params.id)) {
                res.sendStatus(204);
            } else {
                res.status(404).json({ error: "Not found" });
            }
        });
    }

    return app;
}
