import { env } from "./env";
import { getLegacyTranscriptStorageKey } from "./storage-key";

type TranscriptStorageReference = {
  storageKey: string | null;
  repoName: string | null;
  userId: string;
  transcriptId: string;
};

export async function readTranscriptStorage<T extends TranscriptStorageReference>(
  transcript: T,
  reload: () => Promise<T | null | undefined>,
) {
  const storageKey =
    transcript.storageKey ??
    getLegacyTranscriptStorageKey(transcript.repoName, transcript.userId, transcript.transcriptId);
  const object = storageKey ? await env.BUCKET.get(storageKey) : null;
  if (object) {
    return { transcript, storageKey, object };
  }

  // An upload may have replaced and removed the object selected by the first read.
  const latest = await reload();
  if (latest?.storageKey && latest.storageKey !== storageKey) {
    return { transcript: latest, storageKey: latest.storageKey, object: await env.BUCKET.get(latest.storageKey) };
  }

  return { transcript, storageKey, object: null };
}
