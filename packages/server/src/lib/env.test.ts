import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { mkdtemp, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { LocalBucket } from "./env";

describe("LocalBucket", () => {
  let root: string;
  let bucket: LocalBucket;

  beforeEach(async () => {
    root = await mkdtemp(path.join(tmpdir(), "agentlogs-storage-"));
    bucket = new LocalBucket(path.join(root, "bucket"));
  });

  afterEach(async () => {
    await rm(root, { force: true, recursive: true });
  });

  it("creates its root and supports nested object operations", async () => {
    const prefix = "git.example/group/subgroup/project";
    const key = `${prefix}/session.json`;
    const otherKey = `${prefix}/other-session.json`;
    expect(await bucket.get(key)).toBeNull();
    await bucket.delete(key);
    await Promise.all([bucket.put(key, "content"), bucket.put(otherKey, "other content")]);
    expect(await (await bucket.get(key))?.text()).toBe("content");
    expect(await (await bucket.get(otherKey))?.text()).toBe("other content");
    expect(await bucket.head(key)).toEqual({ size: 7 });
    await bucket.delete(key);
    expect(await bucket.head(key)).toBeNull();
  });

  it("rejects keys that resolve to directory aliases", async () => {
    const key = "project//session.json";
    await expect(bucket.put(key, "content")).rejects.toThrow("Invalid storage key");
    await expect(bucket.delete(key)).rejects.toThrow("Invalid storage key");
    expect(await bucket.get(key)).toBeNull();
    expect(await bucket.head(key)).toBeNull();
  });

  it.skipIf(process.platform === "win32")("rejects symbolic links below the configured root", async () => {
    await bucket.put("project/session.json", "content");
    await symlink("project", path.join(root, "bucket/directory-link"));
    await symlink("project/session.json", path.join(root, "bucket/file-link"));

    for (const key of ["directory-link/session.json", "file-link"]) {
      expect(await bucket.get(key)).toBeNull();
      expect(await bucket.head(key)).toBeNull();
      await expect(bucket.put(key, "replacement")).rejects.toThrow("Invalid storage");
      await expect(bucket.delete(key)).rejects.toThrow("Invalid storage");
    }
    expect(await (await bucket.get("project/session.json"))?.text()).toBe("content");
  });
});
