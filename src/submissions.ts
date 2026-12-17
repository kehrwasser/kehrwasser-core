import { randomUUID } from "node:crypto";
import type { Db } from "mongodb";
import { z } from "zod";

export const collections = {
    appointment: "appointments",
    application: "applications",
    registration: "registrations",
} as const;

export type SubmissionType = keyof typeof collections;

const typesBySubject = new Map<string, SubmissionType>([
    ["submissions.appointments", "appointment"],
    ["submissions.applications", "application"],
    ["submissions.registrations", "registration"],
]);

const fields = z.looseObject({
    name: z.string().trim().min(1),
    email: z.email(),
});

function safeKeys(value: Record<string, unknown>) {
    return Object.keys(value).every(
        (key) => key !== "_id" && key !== "__proto__" && !key.startsWith("$") && !key.includes("."),
    );
}

export const submissionFields = fields.refine(safeKeys, "Invalid field name");
export const submissionChanges = fields.partial().refine(
    (value) => safeKeys(value) && !("type" in value) && Object.keys(value).length > 0,
    "Invalid or empty update",
);

type Fields = z.infer<typeof submissionFields>;
type Submission = Fields & { type: SubmissionType };
type StoredSubmission = Submission & { _id: string };

export function submissionFromMessage(subject: string, value: unknown): Submission {
    const type = typesBySubject.get(subject);
    if (!type) throw new Error(`Unknown submission subject: ${subject}`);

    const submission = submissionFields.parse(value);
    if (submission.type !== type) {
        throw new Error(`Submission type does not match subject ${subject}`);
    }

    return { ...submission, type };
}

export function mongoSubmissions(db: Db) {
    const collection = (type: SubmissionType) => db.collection<StoredSubmission>(collections[type]);

    return {
        async ingest(id: string, submission: Submission) {
            await collection(submission.type).updateOne(
                { _id: id },
                { $setOnInsert: submission },
                { upsert: true },
            );
        },
        async create(submission: Submission) {
            const document: StoredSubmission = { ...submission, _id: randomUUID() };
            await collection(submission.type).insertOne(document);
            return document;
        },
        list: (type: SubmissionType) => collection(type).find().limit(100).toArray(),
        get: (type: SubmissionType, id: string) => collection(type).findOne({ _id: id }),
        update: (type: SubmissionType, id: string, changes: Record<string, unknown>) =>
            collection(type).findOneAndUpdate({ _id: id }, { $set: changes }, { returnDocument: "after" }),
        remove: async (type: SubmissionType, id: string) =>
            (await collection(type).deleteOne({ _id: id })).deletedCount === 1,
    };
}
