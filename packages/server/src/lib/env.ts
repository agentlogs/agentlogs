import { constants, type Stats } from "node:fs";
import { lstat, mkdir, open, realpath, rm } from "node:fs/promises";
import path from "node:path";
import { isStoragePathSegment } from "./storage-key";

interface BucketGetResult {
  body: ReadableStream<Uint8Array>;
  size: number;
  text: () => Promise<string>;
  arrayBuffer: () => Promise<ArrayBuffer>;
}

interface BucketHeadResult {
  size: number;
}

type BucketValue = string | Blob | ArrayBuffer | Uint8Array;

function toReadableStream(data: Uint8Array): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(data);
      controller.close();
    },
  });
}

async function normalizeValue(value: BucketValue): Promise<Uint8Array> {
  if (typeof value === "string") {
    return new TextEncoder().encode(value);
  }

  if (value instanceof Blob) {
    return new Uint8Array(await value.arrayBuffer());
  }

  if (value instanceof ArrayBuffer) {
    return new Uint8Array(value);
  }

  return value;
}

async function statIfPresent(filePath: string) {
  try {
    return await lstat(filePath);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

export class LocalBucket {
  constructor(private readonly rootDir: string) {}

  private async resolvePath(
    key: string,
    createDirectories = false,
  ): Promise<{ filePath: string; info: Stats | null } | null> {
    const segments = key.split("/");
    if (!segments.every(isStoragePathSegment)) throw new Error("Invalid storage key");

    if (createDirectories) await mkdir(this.rootDir, { recursive: true });
    let parent: string;
    try {
      parent = await realpath(this.rootDir);
    } catch (error) {
      if (!createDirectories && (error as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw error;
    }

    // The configured root is trusted. Keys may only descend through real directories inside it.
    for (const segment of segments.slice(0, -1)) {
      parent = path.join(parent, segment);
      let info = await statIfPresent(parent);
      if (!info && createDirectories) {
        try {
          await mkdir(parent);
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
        }
        info = await lstat(parent);
      }
      if (!info) return null;
      if (!info.isDirectory()) throw new Error("Invalid storage directory");
    }

    const filePath = path.join(parent, segments[segments.length - 1]);
    const info = await statIfPresent(filePath);
    if (info && !info.isFile()) throw new Error("Invalid storage file");
    return { filePath, info };
  }

  async put(key: string, value: BucketValue, _options?: unknown): Promise<void> {
    const bytes = await normalizeValue(value);
    const object = await this.resolvePath(key, true);
    if (!object) throw new Error("Storage directory not found");

    const file = await open(
      object.filePath,
      constants.O_WRONLY | constants.O_CREAT | constants.O_TRUNC | constants.O_NOFOLLOW,
    );
    try {
      await file.writeFile(bytes);
    } finally {
      await file.close();
    }
  }

  async get(key: string): Promise<BucketGetResult | null> {
    try {
      const object = await this.resolvePath(key);
      if (!object?.info) return null;

      const file = await open(object.filePath, constants.O_RDONLY | constants.O_NOFOLLOW);
      let bytes: Buffer;
      try {
        bytes = await file.readFile();
      } finally {
        await file.close();
      }
      const uint8 = new Uint8Array(bytes);
      return {
        body: toReadableStream(uint8),
        size: uint8.byteLength,
        text: async () => bytes.toString("utf-8"),
        arrayBuffer: async () => uint8.buffer.slice(uint8.byteOffset, uint8.byteOffset + uint8.byteLength),
      };
    } catch {
      return null;
    }
  }

  async head(key: string): Promise<BucketHeadResult | null> {
    try {
      const object = await this.resolvePath(key);
      return object?.info ? { size: object.info.size } : null;
    } catch {
      return null;
    }
  }

  async delete(key: string): Promise<void> {
    const object = await this.resolvePath(key);
    if (object?.info) await rm(object.filePath, { force: true });
  }
}

const webUrl = process.env.WEB_URL || "http://localhost:3000";
const storageDir = process.env.STORAGE_DIR || ".data/storage";
const storageRoot = path.resolve(process.cwd(), storageDir);

export const env = {
  DB: process.env.DB_LOCAL_PATH || ".data/db.sqlite",
  BUCKET: new LocalBucket(storageRoot),
  BETTER_AUTH_SECRET: process.env.BETTER_AUTH_SECRET || "local-dev-secret",
  EMAIL_SENDER: process.env.EMAIL_SENDER || "",
  GITHUB_CLIENT_ID: process.env.GITHUB_CLIENT_ID || "",
  GITHUB_CLIENT_SECRET: process.env.GITHUB_CLIENT_SECRET || "",
  OPENROUTER_API_KEY: process.env.OPENROUTER_API_KEY || "",
  AI_BASE_URL: process.env.AI_BASE_URL || "",
  AI_API_KEY: process.env.AI_API_KEY || "",
  AI_MODEL: process.env.AI_MODEL || "",
  RESEND_API_KEY: process.env.RESEND_API_KEY || "",
  WEB_URL: webUrl,
  GITLAB_CLIENT_ID: process.env.GITLAB_CLIENT_ID || "",
  GITLAB_CLIENT_SECRET: process.env.GITLAB_CLIENT_SECRET || "",
  GITLAB_ISSUER: process.env.GITLAB_ISSUER || "https://gitlab.com",
  WAITLIST_ENABLED: process.env.WAITLIST_ENABLED !== "false",
};
