import { fingerprint } from "./codec.ts";
type Page = { fileId: string; path: string };
type Snapshot = { pages: Record<string, Page> } | null;
// Older publishers used non-UUID identifiers. Only map a file during the
// reviewed import. Never infer publication from a reused path after that.
export async function publicationIds(snapshot: Snapshot) {
  const byPath = new Map<string, string>(),
    byFile = new Map<string, string>();
  for (const { fileId, path } of Object.values(snapshot?.pages ?? {})) {
    if (!fileId) continue;
    let id = fileId;
    if (
      !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(
        id,
      )
    ) {
      const hash = await fingerprint(
        new TextEncoder().encode("diwan-site-id-v1/" + fileId),
      );
      id = [
        hash.slice(0, 8),
        hash.slice(8, 12),
        "4" + hash.slice(13, 16),
        "8" + hash.slice(17, 20),
        hash.slice(20, 32),
      ].join("-");
    }
    if (!path || byFile.has(id) || byPath.has(path))
      throw Error("Ambiguous published identity");
    byPath.set(path, id);
    byFile.set(id, fileId);
  }
  return { byPath, byFile };
}
