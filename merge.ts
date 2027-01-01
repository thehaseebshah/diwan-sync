import { diffArrays } from "diff";
import type { vault } from "./core.ts";
import { pages, type Row, type Service } from "./remote.ts";
type Edit = { start: number; end: number; lines: string[] };
const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
function lines(bytes: Uint8Array) {
  const s = decoder.decode(bytes);
  if (s.includes("\0")) throw Error();
  return s.match(/[^\n]*\n|[^\n]+$/g) ?? [];
}
function changes(base: string[], next: string[]) {
  const parts = diffArrays(base, next, { maxEditLength: 1000, timeout: 150 });
  if (!parts) return;
  const edits: Edit[] = [];
  let i = 0,
    edit: Edit | undefined;
  for (const part of parts) {
    if (!part.added && !part.removed) {
      i += part.count;
      edit = undefined;
      continue;
    }
    if (!edit) {
      edit = { start: i, end: i, lines: [] };
      edits.push(edit);
    }
    if (part.removed) {
      i += part.count;
      edit.end = i;
    } else edit.lines = part.value;
  }
  return edits;
}
export function mergeMarkdown(
  original: Uint8Array,
  left: Uint8Array,
  right: Uint8Array,
) {
  if ([original, left, right].some((b) => b.length > 1024 * 1024)) return;
  try {
    const base = lines(original),
      a = changes(base, lines(left)),
      b = changes(base, lines(right));
    if (!a || !b) return;
    // A diff can slide a deletion across identical neighbours. Combining
    // two such diffs can silently undo one of the edits.
    function ambiguous(edits: Edit[], other: Edit[]) {
      return edits.some(({ start, end }) => {
        if (start === end) return false;
        let lo = start,
          hi = end;
        const width = end - start;
        while (lo > 0 && base[lo - 1] === base[lo - 1 + width]) lo--;
        while (hi < base.length && base[hi] === base[hi - width]) hi++;
        return (
          (lo !== start || hi !== end) &&
          other.some((e) => e.start < hi && e.end >= lo)
        );
      });
    }
    if (ambiguous(a, b) || ambiguous(b, a)) return;
    const edits = [...a, ...b].sort(
      (x, y) => x.start - y.start || x.end - y.end,
    );
    const result: string[] = [];
    let last: Edit | undefined;
    for (const edit of edits) {
      if (
        last &&
        last.start === edit.start &&
        last.end === edit.end &&
        last.lines.join("") === edit.lines.join("")
      )
        continue;
      if (last && (last.end > edit.start || last.start === edit.start)) return;
      result.push(
        base.slice(last?.end ?? 0, edit.start).join(""),
        edit.lines.join(""),
      );
      last = edit;
    }
    result.push(base.slice(last?.end ?? 0).join(""));
    return new TextEncoder().encode(result.join(""));
  } catch {
    return;
  }
}
export async function mergeSiblings(
  client: Awaited<ReturnType<typeof vault>>,
  remote: Service,
  path: string,
  a: Row,
  b: Row,
) {
  if (!/\.md$/i.test(path) || a.file !== b.file) return;
  const graph = new Map<string, Row>();
  for await (const row of pages(remote, "history", 0, a.file)) {
    if (row.file !== a.file) continue;
    await client.metadata(row);
    graph.set(row.id, row);
    if (graph.size > 1024) return;
  }
  // A previous merge has multiple parents. Follow all branches and
  // require a single most recent common ancestor (no arbitrary tie).
  function ancestors(r: Row) {
    const ids = new Set<string>();
    const pending = [r];
    for (const row of pending) {
      if (ids.has(row.id)) continue;
      ids.add(row.id);
      for (const id of row.parents) {
        const parent = graph.get(id);
        if (parent) pending.push(parent);
      }
    }
    return ids;
  }
  const other = ancestors(b);
  const common = new Set([...ancestors(a)].filter((id) => other.has(id)));
  for (const id of [...common])
    for (const parent of graph.get(id)?.parents ?? []) common.delete(parent);
  if (common.size !== 1) return;
  const base = graph.get([...common][0]!);
  if (!base) return;
  const [origin, first, second] = await Promise.all(
    [base, a, b].map((row) => client.metadata(row)),
  );
  if (
    !origin ||
    !first ||
    !second ||
    [origin, first, second].some((m) => !m.blocks || m.blocks.length > 32)
  )
    return;
  // Merge the path separately from non-overlapping content edits.
  if (first.path !== second.path) {
    const moved = first.path === origin.path ? second : first;
    const edited = moved === first ? second : first;
    if (edited.path !== origin.path || !/\.md$/i.test(moved.path)) return;
    path = moved.path;
    if (JSON.stringify(moved.blocks) === JSON.stringify(origin.blocks)) {
      const data = await client.read(remote, edited === first ? a : b);
      if (data) return { path, data };
      return;
    }
  }
  const original = await client.read(remote, base),
    left = await client.read(remote, a),
    right = await client.read(remote, b);
  if (original && left && right) {
    const data = mergeMarkdown(original, left, right);
    if (data) return { path, data };
  }
}
