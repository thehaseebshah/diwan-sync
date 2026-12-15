import { pages, type Row, type Service } from "./remote.ts";
import type { vault } from "./core.ts";
type Client = Awaited<ReturnType<typeof vault>>;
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
