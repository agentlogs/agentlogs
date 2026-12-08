import { createDrizzle } from "@/db";
import { getRasterImageMediaType } from "@agentlogs/shared/image-media-types";
import { createFileRoute } from "@tanstack/react-router";
import { env } from "@/lib/env";
import { eq } from "drizzle-orm";
import { canAccessBlob, canAccessPublicBlob } from "../../db/queries";
import { blobs } from "../../db/schema";
import { createAuth } from "../../lib/auth";
import { logger } from "../../lib/logger";

type BlobAccessResult = { authorized: true; mediaType: string } | { authorized: false; response: Response };

async function checkBlobAccess(request: Request, sha256: string): Promise<BlobAccessResult> {
  const db = createDrizzle(env.DB);
  const auth = createAuth();

  const session = await auth.api.getSession({
    headers: request.headers,
  });

  let hasAccess = false;

  if (session?.user) {
    // Authenticated user - check full access rules
    hasAccess = await canAccessBlob(db, session.user.id, sha256);
  } else {
    // Unauthenticated user - only allow access to public blobs
    hasAccess = await canAccessPublicBlob(db, sha256);
  }

  if (!hasAccess) {
    logger.warn("Blob access denied", {
      sha256: sha256.slice(0, 8),
      userId: session?.user?.id ?? "anonymous",
    });
    return { authorized: false, response: new Response(null, { status: 404 }) };
  }

  // Get media type from blobs table
  const blobRecord = await db
    .select({ mediaType: blobs.mediaType })
    .from(blobs)
    .where(eq(blobs.sha256, sha256))
    .limit(1);

  if (!blobRecord.length) {
    logger.warn("Blob metadata not found", { sha256: sha256.slice(0, 8) });
    return { authorized: false, response: new Response(null, { status: 404 }) };
  }

  return { authorized: true, mediaType: blobRecord[0].mediaType };
}

function blobResponseHeaders(sha256: string, size: number, storedMediaType: string): Headers {
  const mediaType = getRasterImageMediaType(storedMediaType);
  const headers = new Headers({
    "Content-Type": mediaType ?? "application/octet-stream",
    "Content-Length": String(size),
    "Content-Security-Policy": "sandbox",
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": mediaType ? "private, max-age=31536000, immutable" : "private, no-store",
    ETag: sha256,
  });
  if (!mediaType) {
    headers.set("Content-Disposition", "attachment");
  }
  return headers;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const Route = createFileRoute("/api/blobs/$sha256" as any)({
  server: {
    handlers: {
      HEAD: async ({ request, params }: { request: Request; params: { sha256: string } }) => {
        const { sha256 } = params;
        logger.debug("Blob HEAD request received", { sha256: sha256.slice(0, 8) });

        const accessResult = await checkBlobAccess(request, sha256);
        if (!accessResult.authorized) {
          return accessResult.response;
        }

        const object = await env.BUCKET.head(`blobs/${sha256}`);
        if (!object) {
          return new Response(null, { status: 404 });
        }

        return new Response(null, {
          headers: blobResponseHeaders(sha256, object.size, accessResult.mediaType),
        });
      },
      GET: async ({ request, params }: { request: Request; params: { sha256: string } }) => {
        const { sha256 } = params;
        logger.debug("Blob GET request received", { sha256: sha256.slice(0, 8) });

        const accessResult = await checkBlobAccess(request, sha256);
        if (!accessResult.authorized) {
          return accessResult.response;
        }

        const object = await env.BUCKET.get(`blobs/${sha256}`);
        if (!object) {
          logger.warn("Blob not found in R2", { sha256: sha256.slice(0, 8) });
          return new Response("Not found", { status: 404 });
        }

        logger.debug("Serving blob", {
          sha256: sha256.slice(0, 8),
          mediaType: accessResult.mediaType,
        });

        return new Response(object.body, {
          headers: blobResponseHeaders(sha256, object.size, accessResult.mediaType),
        });
      },
    },
  },
});
