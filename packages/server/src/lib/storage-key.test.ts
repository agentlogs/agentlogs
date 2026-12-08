import { describe, expect, it } from "bun:test";
import { createTranscriptStorageKey, getLegacyTranscriptStorageKey, isStoragePathSegment } from "./storage-key";

describe("transcript storage keys", () => {
  it("creates a fresh object key for each upload in the owner's session namespace", async () => {
    const [first, second, otherOwner, otherSession] = await Promise.all([
      createTranscriptStorageKey("user_01", "ses_01"),
      createTranscriptStorageKey("user_01", "ses_01"),
      createTranscriptStorageKey("user_02", "ses_01"),
      createTranscriptStorageKey("user_01", "ses_02"),
    ]);

    expect(first).toMatch(/^private\/v2\/[a-f0-9]{64}\/[a-f0-9-]{36}\.json$/);
    expect(first).not.toBe(second);
    expect(first.split("/")[2]).toBe(second.split("/")[2]);
    expect(first.split("/")[2]).not.toBe(otherOwner.split("/")[2]);
    expect(first.split("/")[2]).not.toBe(otherSession.split("/")[2]);
  });

  it("preserves existing private and repository key formats", () => {
    expect(getLegacyTranscriptStorageKey(null, "user_01", "ses_01")).toBe("private/user_01/ses_01.json");
    expect(getLegacyTranscriptStorageKey("github.com/Owner/Project", "user_01", "a-b_c.d")).toBe(
      "github.com/Owner/Project/a-b_c.d.json",
    );
    expect(getLegacyTranscriptStorageKey("gitlab.example/group/subgroup/project", "user_01", "pi-session-branch")).toBe(
      "gitlab.example/group/subgroup/project/pi-session-branch.json",
    );
  });

  it.skipIf(process.platform === "win32")("supports self-hosted repos with explicit ports", () => {
    expect(getLegacyTranscriptStorageKey("git.example:8443/group/project", "user_01", "ses_01")).toBe(
      "git.example:8443/group/project/ses_01.json",
    );
  });

  it.each(["", ".", "..", "part/other", "part\\other", "part\0other"])("rejects invalid key segments", (segment) => {
    expect(isStoragePathSegment(segment)).toBe(false);
    expect(getLegacyTranscriptStorageKey(null, "user_01", segment)).toBeNull();
  });

  it.each(["git.example//project", "git.example/group/", "PRIVATE/user_01", "blobs/project", "blobſ/project"])(
    "rejects noncanonical or reserved repository paths",
    (repo) => {
      expect(getLegacyTranscriptStorageKey(repo, "user_01", "ses_01")).toBeNull();
    },
  );
});
