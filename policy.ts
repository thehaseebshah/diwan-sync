export type Stamp = { hash: string; mtime: number; size: number; at: number };
export function reusable(
  stamp: Stamp | undefined,
  stat: { mtime: number; size: number },
  hash: string,
  now = Date.now(),
) {
  return (
    !!stamp &&
    stamp.hash === hash &&
    stat.mtime > 0 &&
    stamp.mtime === stat.mtime &&
    stamp.size === stat.size &&
    now >= stamp.at &&
    // Stagger integrity reads over hours 4–6 using the content digest.
    now - stamp.at < (240 + (parseInt(hash.slice(0, 4), 16) % 120 || 0)) * 60000
  );
}
export function automatic(
  direction: "upload" | "download",
  paths: string[],
  removed: Set<string>,
  total: number,
) {
  return (
    paths.length > 0 &&
    paths.length <= Math.min(5, Math.max(1, Math.floor(total / 10))) &&
    (direction === "download" || paths.every((p) => removed.has(p)))
  );
}
