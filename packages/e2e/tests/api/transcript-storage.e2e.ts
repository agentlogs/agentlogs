import { expect, test, type APIRequestContext } from "@playwright/test";
import { eq } from "drizzle-orm";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { convertClaudeCodeTranscript } from "../../../shared/src/claudecode";
import { getTestDb } from "../../utils/db";
import { createRepo, createTranscript, testId } from "../../utils/factories";
import { TEST_STORAGE_DIR } from "../../utils/storage";

function transcriptPayload(repo: string, sessionId: string, message: string) {
  const result = convertClaudeCodeTranscript(
    [
      {
        type: "user",
        message: { role: "user", content: message },
        uuid: `${sessionId}-message`,
        sessionId,
        timestamp: "2026-01-02T03:04:05.000Z",
        cwd: "/tmp/transcript-storage",
      },
    ],
    { gitContext: { repo, branch: "main", relativeCwd: "" } },
  );
  if (!result) throw new Error("Could not convert storage fixture");

  const json = JSON.stringify({ ...result.transcript, preview: "Project preview", summary: "Project summary" });
  return { json, sha256: createHash("sha256").update(json).digest("hex") };
}

async function upload(
  request: APIRequestContext,
  token: string,
  payload: ReturnType<typeof transcriptPayload>,
  id?: string,
) {
  const response = await request.post("/api/ingest", {
    headers: { Authorization: `Bearer ${token}` },
    multipart: {
      ...(id ? { id } : {}),
      visibility: "public",
      unifiedTranscript: payload.json,
      sha256: payload.sha256,
    },
  });
  const body = await response.text();
  expect(response.status(), body).toBe(200);
  return JSON.parse(body) as { id: string; status: string };
}

async function expectPublicMessage(request: APIRequestContext, id: string, message: string) {
  const response = await request.get(`/app/logs/${id}`);
  expect(response.status()).toBe(200);
  expect(await response.text()).toContain(message);
}

test("owners can upload the same repository session and independently update its stored transcript", async ({
  request,
}) => {
  const id = testId();
  const sessionId = `storage-${id}`;
  const repo = `github.com/test/storage-${id}`;
  const legacyId = `legacy-${id}`;
  const repoId = `repository-${id}`;
  const firstUserId = "test-user-id";
  const secondUserId = "other-user-id";
  const legacyMessage = "Original message from the first owner";
  const otherMessage = "Independent message from the second owner";
  const updatedMessage = "Updated message from the first owner";
  const legacy = transcriptPayload(repo, sessionId, legacyMessage);
  const other = transcriptPayload(repo, sessionId, otherMessage);
  const updated = transcriptPayload(repo, sessionId, updatedMessage);

  const legacyPath = path.join(TEST_STORAGE_DIR, repo, `${sessionId}.json`);
  await mkdir(path.dirname(legacyPath), { recursive: true });
  await writeFile(legacyPath, legacy.json);

  const { db, sqlite, schema } = getTestDb();
  try {
    db.insert(schema.repos)
      .values(createRepo(id, { id: repoId, repo }))
      .run();
    db.insert(schema.transcripts)
      .values(
        createTranscript(id, {
          id: legacyId,
          repoId,
          userId: firstUserId,
          transcriptId: sessionId,
          sha256: legacy.sha256,
          visibility: "public",
          storageKey: null,
        }),
      )
      .run();

    const otherResult = await upload(request, "other-session-token", other);
    expect(otherResult.status).toBe("created");
    expect(otherResult.id).not.toBe(legacyId);
    await expectPublicMessage(request, legacyId, legacyMessage);
    await expectPublicMessage(request, otherResult.id, otherMessage);

    expect(await upload(request, "test-session-token", legacy, legacyId)).toMatchObject({
      id: legacyId,
      status: "updated",
    });
    const readRows = () =>
      db.select().from(schema.transcripts).where(eq(schema.transcripts.transcriptId, sessionId)).all();
    const migratedRows = readRows();
    const legacyRow = migratedRows.find((row) => row.userId === firstUserId);
    const otherRow = migratedRows.find((row) => row.userId === secondUserId);
    if (!legacyRow?.storageKey || !otherRow?.storageKey) throw new Error("Both owners need a stored transcript");
    expect(legacyRow.storageKey).not.toBe(otherRow.storageKey);

    expect(await upload(request, "test-session-token", updated, legacyId)).toMatchObject({
      id: legacyId,
      status: "updated",
    });
    const rows = readRows();
    expect(rows).toHaveLength(2);
    const updatedRow = rows.find((row) => row.userId === firstUserId);
    if (!updatedRow?.storageKey) throw new Error("Update needs a stored transcript");
    expect(updatedRow).toMatchObject({ id: legacyId, repoId, sha256: updated.sha256, visibility: "public" });
    expect(updatedRow.storageKey).not.toBe(legacyRow.storageKey);
    expect(rows.find((row) => row.userId === secondUserId)).toMatchObject({
      id: otherResult.id,
      repoId,
      sha256: other.sha256,
      storageKey: otherRow.storageKey,
    });

    await expectPublicMessage(request, legacyId, updatedMessage);
    await expectPublicMessage(request, otherResult.id, otherMessage);
    expect(await readFile(legacyPath, "utf8")).toBe(legacy.json);
  } finally {
    sqlite.close();
  }
});
