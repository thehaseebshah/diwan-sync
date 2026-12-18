import type { Disk } from "./sync.ts";
import { checkPath } from "./core.ts";
// Keep the logical name on the relay. Escape only affected components.
const marker = "~diwan~";
export function localName(path: string) {
  checkPath(path);
  return path
    .split("/")
    .map((s) =>
      s.includes("?") || s.toLowerCase().startsWith(marker)
        ? marker + s.replaceAll("%", "%25").replaceAll("?", "%3F")
        : s,
    )
    .join("/");
}
export function logicalName(path: string) {
  const name = path
    .split("/")
    .map((s) =>
      s.startsWith(marker)
        ? s.slice(marker.length).replaceAll("%3F", "?").replaceAll("%25", "%")
        : s,
    )
    .join("/");
  if (localName(name) !== path)
    throw Error("Rename this reserved filename before syncing: " + path);
  return name;
}
export function portableDisk(d: Disk): Disk {
  return {
    renameCase:
      d.renameCase &&
      ((from, to, hash) => d.renameCase!(localName(from), localName(to), hash)),
    dirty: (p) => !!d.dirty?.(localName(p)),
    modified: (p) => d.modified?.(localName(p)) ?? 0,
    list: () => d.list().map(logicalName),
    read: (p) => d.read(localName(p)),
    replace: (p, h, b) => d.replace(localName(p), h, b),
    unchanged: (p, h) => d.unchanged?.(localName(p), h) ?? false,
    tooLarge: (p) => d.tooLarge?.(localName(p)) ?? false,
  };
}
