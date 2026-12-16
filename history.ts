import { pages, type Row, type Service } from "./remote.ts";
import type { vault } from "./core.ts";
type Client = Awaited<ReturnType<typeof vault>>;
// History is newest first. The relay sequence belongs to the whole vault.
export function versionLabel(
  index: number,
  count: number,
  current: boolean,
  conflict: boolean,
) {
  const number = count - index;
  if (current)
    return conflict ? "Version " + number + " · Conflict" : "Current version";
  if (number === 1) return "Original version";
  if (!conflict && index === 1) return "Previous version";
  return "Version " + number;
}

const dateFormat = new Intl.DateTimeFormat(undefined, {
  day: "numeric",
  month: "short",
  year: "numeric",
});
const timeFormat = new Intl.DateTimeFormat(undefined, {
  hour: "numeric",
  minute: "2-digit",
  second: "2-digit",
});
export function savedTime(ms?: number | null, now = new Date()) {
  if (!ms || !Number.isFinite(ms)) return "";
  const date = new Date(ms);
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const label =
    date.toDateString() === now.toDateString()
      ? "Today"
      : date.toDateString() === yesterday.toDateString()
        ? "Yesterday"
        : dateFormat.format(date);
  return label + " · " + timeFormat.format(date);
}
export async function versions(client: Client, api: Service, file: string) {
  const list: Row[] = [],
    heads = new Set<string>();
  for await (const r of pages(api, "history", 0, file)) {
    if (r.file !== file) throw Error("Invalid file history");
    await client.metadata(r);
    for (const parent of r.parents) heads.delete(parent);
    heads.add(r.id);
    list.push(r);
  }
  return { list: list.reverse(), heads: [...heads].sort() };
}
export async function restore(
  client: Client,
  api: Service,
  row: Row,
  expected: string[],
) {
  const { list, heads } = await versions(client, api, row.file);
  const source = list.find((r) => r.id === row.id);
  if (!source || !heads.length || heads.join() !== expected.join())
    throw Error("This file changed. Reopen history.");
  const { path } = await client.metadata(source);
  const bytes = await client.read(api, source);
  if (!bytes) throw Error("Choose a saved version.");
  const write = await client.prepare(row.file, heads, path, bytes);
  await client.push(api, write);
}
