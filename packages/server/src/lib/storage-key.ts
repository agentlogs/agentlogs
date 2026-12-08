export function isStoragePathSegment(segment: string): boolean {
  if (!segment || segment === "." || segment === ".." || /[/\\\p{Cc}]/u.test(segment)) {
    return false;
  }

  // Windows treats some component names as devices and can resolve colons to alternate data streams.
  return (
    process.platform !== "win32" ||
    (!/[<>:"|?*]|[. ]$/.test(segment) && !/^(?:con|prn|aux|nul|(?:com|lpt)[1-9¹²³])(?:[. ]|$)/i.test(segment))
  );
}

export async function createTranscriptStorageKey(userId: string, transcriptId: string): Promise<string> {
  const identity = new TextEncoder().encode(JSON.stringify([userId, transcriptId]));
  const digest = await crypto.subtle.digest("SHA-256", identity);
  const namespace = Buffer.from(digest).toString("hex");
  return `private/v2/${namespace}/${crypto.randomUUID()}.json`;
}

export function getLegacyTranscriptStorageKey(
  repoId: string | null | undefined,
  userId: string,
  transcriptId: string,
): string | null {
  if (!isStoragePathSegment(transcriptId)) return null;

  if (!repoId) {
    return isStoragePathSegment(userId) ? `private/${userId}/${transcriptId}.json` : null;
  }

  const segments = repoId.split("/");
  if (segments.length < 2 || !segments.every(isStoragePathSegment)) return null;

  // The filesystem can treat case and Unicode variants as the same directory.
  const host = segments[0]
    .normalize("NFKC")
    .replace(/\p{Default_Ignorable_Code_Point}/gu, "")
    .toLowerCase();
  if (host === "private" || host === "blobs") return null;

  return `${repoId}/${transcriptId}.json`;
}
