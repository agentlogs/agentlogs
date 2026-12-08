import { createDrizzle } from "@/db";
import { createFileRoute } from "@tanstack/react-router";
import { env } from "@/lib/env";
import { eq } from "drizzle-orm";
import * as queries from "../../../db/queries";
import { repos, transcripts } from "../../../db/schema";
import { createAuth } from "../../../lib/auth";
import { logger } from "../../../lib/logger";
import { readTranscriptStorage } from "../../../lib/transcript-storage";

async function requireAdmin(request: Request): Promise<string | Response> {
  const auth = createAuth();
  const session = await auth.api.getSession({ headers: request.headers });

  if (!session?.user) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    });
  }

  const db = createDrizzle(env.DB);
  const role = await queries.getUserRole(db, session.user.id);

  if (role !== "admin") {
    return new Response(JSON.stringify({ error: "Forbidden: Admin access required" }), {
      status: 403,
      headers: { "Content-Type": "application/json" },
    });
  }

  return session.user.id;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const Route = createFileRoute("/api/admin/transcript-unified/$id" as any)({
  server: {
    handlers: {
      GET: async ({ request, params }: { request: Request; params: { id: string } }) => {
        const { id } = params;

        // Verify admin status
        const adminResult = await requireAdmin(request);
        if (adminResult instanceof Response) {
          return adminResult;
        }

        const db = createDrizzle(env.DB);

        const loadTranscript = async () => {
          const [transcript] = await db
            .select({
              repoName: repos.repo,
              storageKey: transcripts.storageKey,
              transcriptId: transcripts.transcriptId,
              userId: transcripts.userId,
            })
            .from(transcripts)
            .leftJoin(repos, eq(transcripts.repoId, repos.id))
            .where(eq(transcripts.id, id))
            .limit(1);
          return transcript;
        };
        const initialTranscript = await loadTranscript();

        if (!initialTranscript) {
          logger.warn("Admin transcript download: not found", { id });
          return new Response(JSON.stringify({ error: "Transcript not found" }), {
            status: 404,
            headers: { "Content-Type": "application/json" },
          });
        }

        const {
          object: r2Object,
          storageKey: r2Key,
          transcript,
        } = await readTranscriptStorage(initialTranscript, loadTranscript);
        if (!r2Object) {
          logger.error("Admin transcript download: R2 object not found", { id, r2Key });
          return new Response(JSON.stringify({ error: "Transcript content not found in storage" }), {
            status: 404,
            headers: { "Content-Type": "application/json" },
          });
        }

        logger.info("Admin downloaded unified transcript", {
          adminId: adminResult,
          transcriptId: id,
          transcriptUuid: transcript.transcriptId,
        });

        const content = await r2Object.text();

        return new Response(content, {
          headers: {
            "Content-Type": "application/json",
            "Cache-Control": "no-store",
          },
        });
      },
    },
  },
});
